// ARScene.tsx
// Camera feed + Three.js overlay.
// - MediaPipe tracks hands on the video element.
// - Three.js renders ball-and-stick molecules that follow palm positions
//   when grabbed (pinch) and respond to wrist rotation + two-hand scaling.
// - When two molecules touch, a reaction is checked and product spawns with
//   a glow/particle animation.
//
// Performance design:
// - Geometries and materials are cached by element symbol so spawning a new
//   molecule never reallocates per atom (`getAtomGeometry` / `getAtomMaterial`).
// - Particle bursts share a SINGLE rAF tick driven by `tickEffects` rather than
//   each burst registering its own loop — this keeps the frame budget tight
//   even when 5+ effects fire at once during a reaction commit.
// - Adaptive pixel ratio: the renderer downsamples when frame time creeps over
//   ~28ms so the scene stays responsive on lower-end devices.
// - HUD state (`hands`, `reactionHint`, `headActive`) is throttled — we only
//   call setState when the value actually changes to avoid render storms.

import { useEffect, useRef, useState, useCallback } from "react";
import * as THREE from "three";
import { initHandLandmarker, processResult, type HandFrame } from "@/lib/hand-tracker";
import { initFaceDetector, processFaceResult, type HeadPose } from "@/lib/face-tracker";
import { elementInfo, type Molecule } from "@/lib/chemistry";
import { findMatchingReaction, PROXIMITY_THRESHOLD } from "@/lib/reaction-engine";
import { reactionVisual, type ReactionVisual } from "@/lib/reaction-data";
import type { Reaction } from "@/lib/chemistry";
import MoleculeInfoTooltip from "./MoleculeInfoTooltip";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";

type SpawnedMol = {
  id: string;
  formula: string;
  group: THREE.Group;
  labels: THREE.Sprite[];
  grabbedBy: number | null; // hand index or -1 (mouse) or null
  baseScale: number;
  spawnedAt: number;
  /** Pop-in animation when the product first appears. */
  scaleIn?: { start: number; duration: number };
  /** Currently being consumed by a reaction. */
  reacting?: boolean;
};

type PendingReaction = {
  a: SpawnedMol;
  b: SpawnedMol;
  rx: Reaction;
  visual: ReactionVisual;
  center: THREE.Vector3;
  startedAt: number;
};

const REACTION_WINDUP_MS = 650;

type Props = {
  molecules: Molecule[];
  reactions: Reaction[];
  toSpawn: Molecule | null;
  onSpawned: () => void;
  resetSignal: number;
  educationMode: boolean;
  onReaction: (r: Reaction) => void;
  arOn: boolean;
  /** Head-coupled perspective (parallax via webcam). */
  headTracking?: boolean;
};

// ── Cached geometries / materials ──────────────────────────────────────────
// Indexed by element + lowSpec flag so high/low quality scenes can coexist.

const sphereGeoCache = new Map<string, THREE.SphereGeometry>();
const cylGeoCache = new Map<string, THREE.CylinderGeometry>();
const atomMatCache = new Map<string, THREE.Material>();
let bondMaterial: THREE.MeshStandardMaterial | null = null;
const labelTextureCache: Map<string, THREE.CanvasTexture> = new Map();

function getAtomGeometry(radius: number, lowSpec: boolean): THREE.SphereGeometry {
  const key = `${lowSpec ? "L" : "H"}-${radius.toFixed(3)}`;
  let g = sphereGeoCache.get(key);
  if (!g) {
    const seg = lowSpec ? 14 : 24;
    g = new THREE.SphereGeometry(radius, seg, seg);
    sphereGeoCache.set(key, g);
  }
  return g;
}

function getCylinderGeometry(length: number, lowSpec: boolean): THREE.CylinderGeometry {
  // Round length to 2 decimals so visually-similar bonds share a geometry.
  const rounded = Math.round(length * 100) / 100;
  const key = `${lowSpec ? "L" : "H"}-${rounded.toFixed(2)}`;
  let g = cylGeoCache.get(key);
  if (!g) {
    const seg = lowSpec ? 10 : 14;
    g = new THREE.CylinderGeometry(0.09, 0.09, rounded, seg);
    cylGeoCache.set(key, g);
  }
  return g;
}

function getAtomMaterial(el: string, color: string, lowSpec: boolean): THREE.Material {
  const key = `${lowSpec ? "L" : "H"}-${el}`;
  let m = atomMatCache.get(key);
  if (!m) {
    m = lowSpec
      ? new THREE.MeshStandardMaterial({
          color,
          roughness: 0.45,
          metalness: 0.1,
        })
      : new THREE.MeshPhysicalMaterial({
          color,
          roughness: 0.35,
          metalness: 0.15,
          clearcoat: 0.5,
          clearcoatRoughness: 0.3,
        });
    atomMatCache.set(key, m);
  }
  return m;
}

function getBondMaterial(): THREE.MeshStandardMaterial {
  if (!bondMaterial) {
    bondMaterial = new THREE.MeshStandardMaterial({
      color: "#d4d7de",
      roughness: 0.55,
      metalness: 0.18,
    });
  }
  return bondMaterial;
}

function getLabelTexture(text: string): THREE.CanvasTexture {
  let tex = labelTextureCache.get(text);
  if (tex) return tex;
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, 128, 128);
  ctx.fillStyle = "rgba(255,255,255,0.92)";
  ctx.beginPath();
  ctx.arc(64, 64, 48, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#0f1e3d";
  ctx.font = "bold 56px Inter, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, 64, 68);
  tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  labelTextureCache.set(text, tex);
  return tex;
}

function makeTextSprite(text: string): THREE.Sprite {
  const tex = getLabelTexture(text);
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(0.55, 0.55, 1);
  return sprite;
}

// Build a ball-and-stick group for a molecule.
function buildMoleculeGroup(
  m: Molecule,
  withLabels: boolean,
  lowSpec = false,
): { group: THREE.Group; labels: THREE.Sprite[] } {
  const group = new THREE.Group();
  group.userData.formula = m.formula;
  const labels: THREE.Sprite[] = [];

  for (const a of m.atoms) {
    const info = elementInfo(a.el);
    const geo = getAtomGeometry(info.radius, lowSpec);
    const mat = getAtomMaterial(a.el, info.color, lowSpec);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(a.x, a.y, a.z);
    mesh.userData = { isAtom: true, el: a.el };
    group.add(mesh);

    if (withLabels) {
      const sprite = makeTextSprite(a.el);
      sprite.position.set(a.x, a.y + info.radius + 0.25, a.z);
      group.add(sprite);
      labels.push(sprite);
    }
  }

  for (const b of m.bonds) {
    const pa = new THREE.Vector3(m.atoms[b.a].x, m.atoms[b.a].y, m.atoms[b.a].z);
    const pb = new THREE.Vector3(m.atoms[b.b].x, m.atoms[b.b].y, m.atoms[b.b].z);
    const count = Math.min(3, Math.max(1, b.order));
    const axis = new THREE.Vector3().subVectors(pb, pa);
    const len = axis.length();
    axis.normalize();
    const perp =
      Math.abs(axis.y) < 0.9
        ? new THREE.Vector3().crossVectors(axis, new THREE.Vector3(0, 1, 0)).normalize()
        : new THREE.Vector3().crossVectors(axis, new THREE.Vector3(1, 0, 0)).normalize();
    const geo = getCylinderGeometry(len, lowSpec);
    const mat = getBondMaterial();

    for (let i = 0; i < count; i++) {
      const offset = (i - (count - 1) / 2) * 0.14;
      const cyl = new THREE.Mesh(geo, mat);
      cyl.position.copy(pa).add(axis.clone().multiplyScalar(len * 0.5));
      cyl.position.add(perp.clone().multiplyScalar(offset));
      cyl.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis);
      group.add(cyl);
    }
  }
  return { group, labels };
}

// ── Effect manager ──────────────────────────────────────────────────────────
// All particle/shockwave/equation effects share a single update tick and a
// pool of reusable Points objects. This avoids dozens of independent rAF loops
// firing during a reaction commit.

type ParticleEffect = {
  kind: "burst";
  points: THREE.Points;
  geom: THREE.BufferGeometry;
  mat: THREE.PointsMaterial;
  vel: Float32Array;
  count: number;
  start: number;
  life: number;
  gravity: number;
};

type RingEffect = {
  kind: "ring";
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  geom: THREE.RingGeometry;
  start: number;
  life: number;
};

type SpriteEffect = {
  kind: "sprite";
  sprite: THREE.Sprite;
  mat: THREE.SpriteMaterial;
  tex: THREE.CanvasTexture;
  baseY: number;
  start: number;
  life: number;
};

type Effect = ParticleEffect | RingEffect | SpriteEffect;

class EffectManager {
  scene: THREE.Scene;
  effects: Effect[] = [];

  constructor(scene: THREE.Scene) {
    this.scene = scene;
  }

  spawnBurst(
    position: THREE.Vector3,
    color: string,
    opts?: { count?: number; size?: number; speed?: number; life?: number; gravity?: number },
  ) {
    const count = opts?.count ?? 60;
    const size = opts?.size ?? 0.18;
    const speed = opts?.speed ?? 4;
    const life = opts?.life ?? 1.2;
    const gravity = opts?.gravity ?? 0;

    const geom = new THREE.BufferGeometry();
    const pos = new Float32Array(count * 3);
    const vel = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = position.x;
      pos[i * 3 + 1] = position.y;
      pos[i * 3 + 2] = position.z;
      vel[i * 3] = (Math.random() - 0.5) * speed;
      vel[i * 3 + 1] = (Math.random() - 0.5) * speed;
      vel[i * 3 + 2] = (Math.random() - 0.5) * speed;
    }
    geom.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
      color,
      size,
      transparent: true,
      opacity: 1,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const points = new THREE.Points(geom, mat);
    this.scene.add(points);
    this.effects.push({
      kind: "burst",
      points,
      geom,
      mat,
      vel,
      count,
      start: performance.now(),
      life,
      gravity,
    });
  }

  spawnShockwave(position: THREE.Vector3, color: string) {
    const geom = new THREE.RingGeometry(0.1, 0.32, 36);
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geom, mat);
    mesh.position.copy(position);
    this.scene.add(mesh);
    this.effects.push({ kind: "ring", mesh, mat, geom, start: performance.now(), life: 0.7 });
  }

  spawnEquation(position: THREE.Vector3, equation: string) {
    const canvas = document.createElement("canvas");
    canvas.width = 1024;
    canvas.height = 256;
    const ctx = canvas.getContext("2d")!;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "rgba(12,18,30,0.82)";
    roundRect(ctx, 12, 70, canvas.width - 24, 116, 40);
    ctx.fill();
    ctx.strokeStyle = "rgba(125,226,255,0.55)";
    ctx.lineWidth = 3;
    roundRect(ctx, 12, 70, canvas.width - 24, 116, 40);
    ctx.stroke();
    ctx.fillStyle = "#eaf6ff";
    ctx.font = "bold 64px 'JetBrains Mono', monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(equation, canvas.width / 2, canvas.height / 2 + 4);

    const tex = new THREE.CanvasTexture(canvas);
    tex.anisotropy = 2;
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
    const sprite = new THREE.Sprite(mat);
    sprite.scale.set(5.2, 1.3, 1);
    sprite.position.copy(position).add(new THREE.Vector3(0, 1.6, 0));
    this.scene.add(sprite);
    this.effects.push({
      kind: "sprite",
      sprite,
      mat,
      tex,
      baseY: sprite.position.y,
      start: performance.now(),
      life: 2.6,
    });
  }

  /** Advance every active effect — call once per frame. */
  tick(now: number, dtSeconds: number) {
    for (let i = this.effects.length - 1; i >= 0; i--) {
      const e = this.effects[i];
      const t = (now - e.start) / 1000;
      if (e.kind === "burst") {
        const arr = e.geom.attributes.position.array as Float32Array;
        for (let j = 0; j < e.count; j++) {
          e.vel[j * 3 + 1] -= e.gravity * dtSeconds;
          arr[j * 3] += e.vel[j * 3] * dtSeconds;
          arr[j * 3 + 1] += e.vel[j * 3 + 1] * dtSeconds;
          arr[j * 3 + 2] += e.vel[j * 3 + 2] * dtSeconds;
          // exponential damp
          e.vel[j * 3] *= 0.94;
          e.vel[j * 3 + 1] *= 0.94;
          e.vel[j * 3 + 2] *= 0.94;
        }
        e.geom.attributes.position.needsUpdate = true;
        e.mat.opacity = Math.max(0, 1 - t / e.life);
        if (t >= e.life) {
          this.scene.remove(e.points);
          e.geom.dispose();
          e.mat.dispose();
          this.effects.splice(i, 1);
        }
      } else if (e.kind === "ring") {
        const s = 1 + (t / e.life) * 9;
        e.mesh.scale.set(s, s, s);
        e.mat.opacity = Math.max(0, 0.9 * (1 - t / e.life));
        if (t >= e.life) {
          this.scene.remove(e.mesh);
          e.geom.dispose();
          e.mat.dispose();
          this.effects.splice(i, 1);
        }
      } else {
        e.sprite.position.y = e.baseY + t * 0.5;
        const k = t < 0.3 ? t / 0.3 : t > e.life - 0.6 ? Math.max(0, (e.life - t) / 0.6) : 1;
        e.mat.opacity = k;
        if (t >= e.life) {
          this.scene.remove(e.sprite);
          e.tex.dispose();
          e.mat.dispose();
          this.effects.splice(i, 1);
        }
      }
    }
  }

  clear() {
    for (const e of this.effects) {
      if (e.kind === "burst") {
        this.scene.remove(e.points);
        e.geom.dispose();
        e.mat.dispose();
      } else if (e.kind === "ring") {
        this.scene.remove(e.mesh);
        e.geom.dispose();
        e.mat.dispose();
      } else {
        this.scene.remove(e.sprite);
        e.tex.dispose();
        e.mat.dispose();
      }
    }
    this.effects.length = 0;
  }
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// ── Head-coupled perspective ────────────────────────────────────────────────
function applyOffAxisProjection(
  camera: THREE.PerspectiveCamera,
  eye: { x: number; y: number; z: number },
  screenHalfW: number,
  screenHalfH: number,
  near: number,
  far: number,
) {
  const n = near;
  const dz = Math.max(0.01, eye.z);
  const left = ((-screenHalfW - eye.x) * n) / dz;
  const right = ((screenHalfW - eye.x) * n) / dz;
  const top = ((screenHalfH - eye.y) * n) / dz;
  const bottom = ((-screenHalfH - eye.y) * n) / dz;

  camera.projectionMatrix.makePerspective(left, right, top, bottom, n, far);
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  camera.position.set(eye.x, eye.y, eye.z);
  camera.quaternion.identity();
  camera.updateMatrixWorld(true);
}

export default function ARScene({
  molecules,
  reactions,
  toSpawn,
  onSpawned,
  resetSignal,
  educationMode,
  onReaction,
  arOn,
  headTracking = false,
}: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const trashRef = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState("Đang khởi tạo…");
  const [handCount, setHandCount] = useState(0);
  const [hasSpawnedMolecules, setHasSpawnedMolecules] = useState(false);
  const [trashHot, setTrashHot] = useState(false);
  const [isDraggingUI, setIsDraggingUI] = useState(false);
  const [hoveredAtom, setHoveredAtom] = useState<{ symbol: string; x: number; y: number } | null>(
    null,
  );
  const [flash, setFlash] = useState<{ color: string; key: number } | null>(null);
  const [reactionHint, setReactionHint] = useState<{ label: string; icon: string } | null>(null);
  const [fps, setFps] = useState(60);
  const [showFps, setShowFps] = useState(false);

  const hoveredElRef = useRef<string | null>(null);

  const lowSpecRef = useRef<boolean>(
    typeof navigator !== "undefined" &&
      (navigator.maxTouchPoints > 0 || /Mobi|Android/i.test(navigator.userAgent)),
  );

  const spawnedRef = useRef<SpawnedMol[]>([]);
  const pendingReactionRef = useRef<PendingReaction | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const effectsRef = useRef<EffectManager | null>(null);
  const handFrameRef = useRef<HandFrame>({ hands: [], timestamp: 0 });
  const educationRef = useRef(educationMode);
  const reactionsRef = useRef(reactions);
  const moleculesRef = useRef(molecules);
  const onReactionRef = useRef(onReaction);
  const arOnRef = useRef(arOn);

  // Head-coupled perspective state.
  const headTrackingRef = useRef(headTracking);
  const headPoseRef = useRef<HeadPose | null>(null);
  const eyeRef = useRef({ x: 0, y: 0, z: 8 });
  const baseCameraZRef = useRef(8);
  const lastFaceTsRef = useRef(-1);
  const faceDetectorRef = useRef<Awaited<ReturnType<typeof initFaceDetector>> | null>(null);
  const [headActive, setHeadActive] = useState(false);

  // Adaptive pixel-ratio: when frame time blows out, we drop pixel ratio.
  const pixelRatioRef = useRef(1);
  // Throttled HUD/hint state
  const lastHintLabelRef = useRef<string | null>(null);

  // Mouse drag refs
  const raycasterRef = useRef(new THREE.Raycaster());
  const mouseRef = useRef(new THREE.Vector2());
  const dragPlaneRef = useRef(new THREE.Plane(new THREE.Vector3(0, 0, 1), 0));
  const isDraggingRef = useRef(false);
  const draggedMolRef = useRef<SpawnedMol | null>(null);
  const intersectionRef = useRef(new THREE.Vector3());

  const syncSpawnedState = useCallback(() => {
    setHasSpawnedMolecules(spawnedRef.current.length > 0);
  }, []);

  const isOverTrash = useCallback((clientX: number, clientY: number) => {
    const trash = trashRef.current;
    if (!trash) return false;
    const rect = trash.getBoundingClientRect();
    return (
      clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom
    );
  }, []);

  const removeSpawnedMolecule = useCallback(
    (mol: SpawnedMol) => {
      const scene = sceneRef.current;
      if (!scene) return;

      scene.remove(mol.group);
      spawnedRef.current = spawnedRef.current.filter((item) => item !== mol);
      if (draggedMolRef.current === mol) {
        draggedMolRef.current = null;
        isDraggingRef.current = false;
        setIsDraggingUI(false);
      }
      syncSpawnedState();
    },
    [syncSpawnedState],
  );

  educationRef.current = educationMode;
  reactionsRef.current = reactions;
  moleculesRef.current = molecules;
  onReactionRef.current = onReaction;
  arOnRef.current = arOn;
  headTrackingRef.current = headTracking;

  // ── Main setup effect (mount once) ────────────────────────────────────────
  useEffect(() => {
    const wrap = wrapRef.current!;
    const canvas = canvasRef.current!;

    const isMobileLike =
      typeof navigator !== "undefined" &&
      (navigator.maxTouchPoints > 0 || /Mobi|Android/i.test(navigator.userAgent));
    const lowSpec = isMobileLike;
    lowSpecRef.current = lowSpec;

    const renderer = new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: !lowSpec,
      powerPreference: "high-performance",
      preserveDrawingBuffer: false,
      stencil: false,
    });
    const initialPR = Math.min(lowSpec ? 1.25 : 2, window.devicePixelRatio || 1);
    pixelRatioRef.current = initialPR;
    renderer.setPixelRatio(initialPR);
    renderer.setSize(wrap.clientWidth, wrap.clientHeight);
    rendererRef.current = renderer;

    const scene = new THREE.Scene();
    sceneRef.current = scene;
    effectsRef.current = new EffectManager(scene);

    const camera = new THREE.PerspectiveCamera(55, wrap.clientWidth / wrap.clientHeight, 0.1, 100);
    camera.position.set(0, 0, 8);
    cameraRef.current = camera;

    const ambient = new THREE.AmbientLight(0xffffff, 0.9);
    const key = new THREE.DirectionalLight(0xffffff, 1.1);
    key.position.set(4, 6, 4);
    const rim = new THREE.DirectionalLight(0x88ccff, 0.6);
    rim.position.set(-5, -2, -4);
    scene.add(ambient, key, rim);

    const onResize = () => {
      renderer.setSize(wrap.clientWidth, wrap.clientHeight);
      camera.aspect = wrap.clientWidth / wrap.clientHeight;
      camera.updateProjectionMatrix();
    };
    window.addEventListener("resize", onResize);

    const raycaster = raycasterRef.current;
    const mouse = mouseRef.current;
    const dragPlane = dragPlaneRef.current;
    const intersection = intersectionRef.current;

    const onPointerDown = (e: PointerEvent) => {
      const rect = wrap.getBoundingClientRect();
      mouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      mouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      raycaster.setFromCamera(mouse, camera);
      const meshes = spawnedRef.current.map((m) => m.group);
      const intersects = raycaster.intersectObjects(meshes, true);

      if (intersects.length > 0) {
        let hitGroup = intersects[0].object as THREE.Object3D;
        while (hitGroup.parent && hitGroup.parent.type !== "Scene") {
          if (spawnedRef.current.some((m) => m.group === hitGroup)) break;
          hitGroup = hitGroup.parent;
        }
        const mol = spawnedRef.current.find((m) => m.group === hitGroup);
        if (mol) {
          isDraggingRef.current = true;
          draggedMolRef.current = mol;
          dragPlane.set(new THREE.Vector3(0, 0, 1), 0);
          mol.grabbedBy = -1;
          setIsDraggingUI(true);
        }
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const rect = wrap.getBoundingClientRect();
      mouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      mouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      raycaster.setFromCamera(mouse, camera);

      if (isDraggingRef.current && draggedMolRef.current) {
        if (raycaster.ray.intersectPlane(dragPlane, intersection)) {
          draggedMolRef.current.group.position.copy(intersection);
        }
        setTrashHot(isOverTrash(e.clientX, e.clientY));
        if (hoveredElRef.current !== null) {
          hoveredElRef.current = null;
          setHoveredAtom(null);
        }
      } else if (!arOnRef.current) {
        setTrashHot(false);
        const meshes = spawnedRef.current.map((m) => m.group);
        const intersects = raycaster.intersectObjects(meshes, true);
        if (intersects.length > 0) {
          const obj = intersects[0].object;
          if (obj.userData?.isAtom) {
            const el = obj.userData.el;
            if (hoveredElRef.current !== el) {
              hoveredElRef.current = el;
              setHoveredAtom({ symbol: el, x: e.clientX, y: e.clientY });
            }
          } else if (hoveredElRef.current !== null) {
            hoveredElRef.current = null;
            setHoveredAtom(null);
          }
        } else if (hoveredElRef.current !== null) {
          hoveredElRef.current = null;
          setHoveredAtom(null);
        }
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (isDraggingRef.current && draggedMolRef.current) {
        const dragged = draggedMolRef.current;
        dragged.grabbedBy = null;
        if (isOverTrash(e.clientX, e.clientY)) {
          removeSpawnedMolecule(dragged);
          setTrashHot(false);
          setIsDraggingUI(false);
          return;
        }
        isDraggingRef.current = false;
        draggedMolRef.current = null;
        setTrashHot(false);
        setIsDraggingUI(false);
      }
    };

    canvas.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const cam = cameraRef.current;
      if (!cam) return;
      if (headTrackingRef.current && arOnRef.current) return;
      const next = cam.position.z + e.deltaY * 0.01;
      const clamped = Math.max(3, Math.min(20, next));
      cam.position.z = clamped;
      baseCameraZRef.current = clamped;
      eyeRef.current.z = clamped;
      cam.updateProjectionMatrix();
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });

    let rafId = 0;
    let lastHandTs = -1;
    let lastHandRunAt = 0;
    let lastFaceRunAt = 0;
    const HAND_INTERVAL_MS = lowSpec ? 50 : 33;
    const FACE_INTERVAL_MS = 50;
    let visible = !document.hidden;
    const onVisibility = () => {
      visible = !document.hidden;
    };
    document.addEventListener("visibilitychange", onVisibility);

    let lastReportedHandCount = -1;

    // FPS / adaptive PR
    const frameTimes: number[] = [];
    let lastFrameAt = performance.now();
    let lastFpsReportAt = performance.now();
    let lastPrAdjustAt = performance.now();

    const NEAR = 0.1;
    const FAR = 100;

    const loop = () => {
      rafId = requestAnimationFrame(loop);
      if (!visible) return;
      const now = performance.now();
      const dt = (now - lastFrameAt) / 1000;
      lastFrameAt = now;

      // Track frame time for FPS + adaptive pixel ratio.
      frameTimes.push(dt);
      if (frameTimes.length > 60) frameTimes.shift();

      const video = videoRef.current;
      const landmarker = (
        window as unknown as { __hl?: Awaited<ReturnType<typeof initHandLandmarker>> }
      ).__hl;
      if (video && video.readyState >= 2 && landmarker && now - lastHandRunAt >= HAND_INTERVAL_MS) {
        const ts = now;
        if (ts !== lastHandTs) {
          try {
            const result = landmarker.detectForVideo(video, ts);
            handFrameRef.current = processResult(result, ts);
            const c = handFrameRef.current.hands.length;
            if (c !== lastReportedHandCount) {
              lastReportedHandCount = c;
              setHandCount(c);
            }
            lastHandTs = ts;
            lastHandRunAt = now;
          } catch {
            /* MediaPipe occasionally throws on odd timestamps */
          }
        }
      }

      // Head tracking
      const faceDet = faceDetectorRef.current;
      if (
        headTrackingRef.current &&
        arOnRef.current &&
        video &&
        video.readyState >= 2 &&
        faceDet &&
        now - lastFaceRunAt >= FACE_INTERVAL_MS
      ) {
        const ts = now + 1;
        if (ts !== lastFaceTsRef.current) {
          try {
            const res = faceDet.detectForVideo(video, ts);
            const pose = processFaceResult(res, video.videoWidth, video.videoHeight);
            headPoseRef.current = pose;
            lastFaceTsRef.current = ts;
            lastFaceRunAt = now;
          } catch {
            /* skip bad timestamp */
          }
        }
      } else if (!headTrackingRef.current || !arOnRef.current) {
        headPoseRef.current = null;
      }

      updateCamera(NEAR, FAR);
      updateMolecules();
      effectsRef.current?.tick(now, Math.min(0.05, dt));
      renderer.render(scene, camera);

      // Adaptive PR + FPS — sample every 1s.
      if (now - lastFpsReportAt > 1000) {
        const avg = frameTimes.reduce((s, x) => s + x, 0) / Math.max(1, frameTimes.length);
        const f = avg > 0 ? Math.min(120, Math.round(1 / avg)) : 60;
        setFps((prev) => (Math.abs(prev - f) > 1 ? f : prev));
        lastFpsReportAt = now;

        // Adjust PR at most every 2.5s and never above device max.
        if (now - lastPrAdjustAt > 2500) {
          const deviceMax = window.devicePixelRatio || 1;
          const cur = pixelRatioRef.current;
          if (avg > 0.045 && cur > 1) {
            // > ~22fps target: reduce by 0.25
            const next = Math.max(1, cur - 0.25);
            if (next < cur) {
              pixelRatioRef.current = next;
              renderer.setPixelRatio(next);
              lastPrAdjustAt = now;
            }
          } else if (avg < 0.022 && cur < deviceMax) {
            const next = Math.min(deviceMax, lowSpec ? 1.5 : 2, cur + 0.25);
            if (next > cur) {
              pixelRatioRef.current = next;
              renderer.setPixelRatio(next);
              lastPrAdjustAt = now;
            }
          }
        }
      }
    };
    loop();

    return () => {
      window.removeEventListener("resize", onResize);
      canvas.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("wheel", onWheel);
      document.removeEventListener("visibilitychange", onVisibility);
      cancelAnimationFrame(rafId);
      effectsRef.current?.clear();
      renderer.dispose();
      spawnedRef.current.forEach((s) => scene.remove(s.group));
      spawnedRef.current = [];
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Start camera + hand tracking when arOn becomes true.
  useEffect(() => {
    if (!arOn) {
      setStatus("AR đã tắt");
      const v = videoRef.current;
      if (v && v.srcObject) {
        (v.srcObject as MediaStream).getTracks().forEach((t) => t.stop());
        v.srcObject = null;
      }
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        setStatus("Đang khởi động camera…");
        const isMobileLike =
          typeof navigator !== "undefined" &&
          (navigator.maxTouchPoints > 0 || /Mobi|Android/i.test(navigator.userAgent));
        const stream = await navigator.mediaDevices.getUserMedia({
          video: isMobileLike
            ? { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } }
            : { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        const v = videoRef.current!;
        v.srcObject = stream;
        await v.play();
        setStatus("Đang tải nhận diện tay…");
        const hl = await initHandLandmarker();
        (window as unknown as { __hl?: unknown }).__hl = hl;
        setStatus("Sẵn sàng — đưa tay trước camera");
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : "Camera error";
        setStatus("Camera: " + msg);
        toast.error("Không thể bật camera", {
          description:
            "Phòng thí nghiệm vẫn hoạt động ở chế độ 3D — bạn có thể kéo thả phân tử bằng chuột. Hãy cấp quyền camera để dùng AR.",
        });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [arOn]);

  // Spawn molecule when parent asks.
  useEffect(() => {
    if (!toSpawn || !sceneRef.current) return;
    const { group, labels } = buildMoleculeGroup(toSpawn, educationRef.current, lowSpecRef.current);
    group.position.set(
      (Math.random() - 0.5) * 2,
      (Math.random() - 0.5) * 1,
      (Math.random() - 0.5) * 3,
    );
    sceneRef.current.add(group);
    spawnedRef.current.push({
      id: crypto.randomUUID(),
      formula: toSpawn.formula,
      group,
      labels,
      grabbedBy: null,
      baseScale: 1,
      spawnedAt: performance.now(),
      scaleIn: { start: performance.now(), duration: 320 },
    });
    syncSpawnedState();
    setTrashHot(false);
    effectsRef.current?.spawnBurst(group.position.clone(), "#67d0ff", {
      count: lowSpecRef.current ? 24 : 50,
      size: 0.16,
      speed: 3,
      life: 0.9,
    });
    onSpawned();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toSpawn]);

  // Reset signal clears scene.
  useEffect(() => {
    if (resetSignal === 0) return;
    const s = sceneRef.current;
    if (!s) return;
    spawnedRef.current.forEach((m) => s.remove(m.group));
    spawnedRef.current = [];
    pendingReactionRef.current = null;
    setReactionHint(null);
    lastHintLabelRef.current = null;
    syncSpawnedState();
    setTrashHot(false);
    effectsRef.current?.clear();
  }, [resetSignal, syncSpawnedState]);

  useEffect(() => {
    if (!flash) return;
    const id = setTimeout(() => setFlash(null), 650);
    return () => clearTimeout(id);
  }, [flash]);

  useEffect(() => {
    if (!headTracking || !arOn) return;
    let cancelled = false;
    initFaceDetector()
      .then((d) => {
        if (!cancelled) faceDetectorRef.current = d;
      })
      .catch(() => {
        /* model load failed — silently keep classic perspective */
      });
    return () => {
      cancelled = true;
    };
  }, [headTracking, arOn]);

  // Toggle labels when education mode changes.
  useEffect(() => {
    spawnedRef.current.forEach((m) => {
      m.labels.forEach((l) => (l.visible = educationMode));
    });
  }, [educationMode]);

  // Keyboard shortcut: Shift+P to toggle FPS HUD.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.shiftKey && (e.key === "P" || e.key === "p")) {
        setShowFps((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  function updateCamera(near: number, far: number) {
    const camera = cameraRef.current;
    const wrap = wrapRef.current;
    if (!camera || !wrap) return;

    const aspect = wrap.clientWidth / Math.max(1, wrap.clientHeight);
    const screenHalfH = 4.2;
    const screenHalfW = screenHalfH * aspect;

    const pose = headPoseRef.current;
    const wantHead = headTrackingRef.current && arOnRef.current && !!pose;

    if (wantHead && pose) {
      const nx = (0.5 - pose.x) * 2;
      const ny = (pose.y - 0.5) * 2;
      const AMP_X = 6.5;
      const AMP_Y = 4.0;
      const s = Math.min(0.25, Math.max(0.05, pose.size));
      const t = (s - 0.05) / (0.25 - 0.05);
      const targetZ = 9.5 - t * 4.0;

      const target = { x: nx * AMP_X, y: ny * AMP_Y, z: targetZ };
      const k = 0.18;
      eyeRef.current.x += (target.x - eyeRef.current.x) * k;
      eyeRef.current.y += (target.y - eyeRef.current.y) * k;
      eyeRef.current.z += (target.z - eyeRef.current.z) * k;

      if (!headActive) setHeadActive(true);
      applyOffAxisProjection(camera, eyeRef.current, screenHalfW, screenHalfH, near, far);
    } else {
      const baseZ = baseCameraZRef.current;
      const target = { x: 0, y: 0, z: baseZ };
      const k = 0.12;
      eyeRef.current.x += (target.x - eyeRef.current.x) * k;
      eyeRef.current.y += (target.y - eyeRef.current.y) * k;
      eyeRef.current.z += (target.z - eyeRef.current.z) * k;

      const drifting =
        Math.abs(eyeRef.current.x) > 0.01 ||
        Math.abs(eyeRef.current.y) > 0.01 ||
        Math.abs(eyeRef.current.z - baseZ) > 0.01;

      if (drifting) {
        applyOffAxisProjection(camera, eyeRef.current, screenHalfW, screenHalfH, near, far);
      } else {
        eyeRef.current.x = 0;
        eyeRef.current.y = 0;
        eyeRef.current.z = baseZ;
        camera.position.set(0, 0, baseZ);
        camera.quaternion.identity();
        camera.fov = 55;
        camera.aspect = aspect;
        camera.updateProjectionMatrix();
        camera.updateMatrixWorld(true);
      }
      if (headActive) setHeadActive(false);
    }
  }

  function updateMolecules() {
    const scene = sceneRef.current;
    if (!scene) return;
    const frame = handFrameRef.current;
    const now = performance.now();

    spawnedRef.current.forEach((m) => {
      if (m.scaleIn) {
        const t = (now - m.scaleIn.start) / m.scaleIn.duration;
        if (t >= 1) {
          m.group.scale.setScalar(m.baseScale);
          m.scaleIn = undefined;
        } else {
          const k = 1 - Math.pow(1 - t, 3);
          const overshoot = Math.sin(t * Math.PI) * 0.18;
          m.group.scale.setScalar(m.baseScale * (k + overshoot));
        }
      }
    });

    if (pendingReactionRef.current) {
      advancePendingReaction(now);
      return;
    }

    const handsWorld = frame.hands.map((h) => ({
      ...h,
      world: new THREE.Vector3((0.5 - h.palm.x) * 10, -(h.palm.y - 0.5) * 6, 0),
    }));

    spawnedRef.current.forEach((m) => {
      if (m.grabbedBy === -1) {
        m.group.rotation.y += 0.01;
        return;
      }

      let nearestIdx = -1;
      let nearestDist = Infinity;
      handsWorld.forEach((h, i) => {
        const d = h.world.distanceTo(m.group.position);
        if (d < nearestDist) {
          nearestDist = d;
          nearestIdx = i;
        }
      });

      const nearest = nearestIdx >= 0 ? handsWorld[nearestIdx] : null;
      if (nearest && nearest.pinch > 0.55 && nearestDist < 2.5) {
        m.grabbedBy = nearestIdx;
      } else if (m.grabbedBy !== null) {
        const h = handsWorld[m.grabbedBy];
        if (!h || h.pinch < 0.35) m.grabbedBy = null;
      }

      if (m.grabbedBy !== null && handsWorld[m.grabbedBy]) {
        const h = handsWorld[m.grabbedBy];
        m.group.position.lerp(h.world, 0.35);
        m.group.rotation.z = -h.roll;
        m.group.rotation.y += 0.01;
      } else {
        m.group.rotation.y += 0.004;
        m.group.rotation.x += 0.002;
      }
    });

    if (handsWorld.length === 2 && spawnedRef.current.length > 0) {
      const anyGrabbed = spawnedRef.current.find((m) => m.grabbedBy !== null);
      if (anyGrabbed && handsWorld[0].pinch > 0.5 && handsWorld[1].pinch > 0.5) {
        const d = handsWorld[0].world.distanceTo(handsWorld[1].world);
        const targetScale = Math.max(0.5, Math.min(2.5, d / 4));
        anyGrabbed.group.scale.lerp(new THREE.Vector3(targetScale, targetScale, targetScale), 0.15);
      }
    }

    // Reaction proximity check.
    let hintLabel: string | null = null;
    let hintIcon = "";
    for (let i = 0; i < spawnedRef.current.length; i++) {
      for (let j = i + 1; j < spawnedRef.current.length; j++) {
        const a = spawnedRef.current[i];
        const b = spawnedRef.current[j];
        if (now - a.spawnedAt < 400 || now - b.spawnedAt < 400) continue;
        const d = a.group.position.distanceTo(b.group.position);
        const rx = findMatchingReaction([a.formula, b.formula], reactionsRef.current);
        if (!rx) continue;

        if (d < PROXIMITY_THRESHOLD * 2.2 && hintLabel === null) {
          const v = reactionVisual(rx);
          hintLabel = v.label;
          hintIcon = v.icon;
        }

        if (d < PROXIMITY_THRESHOLD) {
          beginReaction(a, b, rx);
          return;
        }
      }
    }
    // Throttle setReactionHint by label change to prevent re-renders every frame.
    if (hintLabel !== lastHintLabelRef.current) {
      lastHintLabelRef.current = hintLabel;
      setReactionHint(hintLabel ? { label: hintLabel, icon: hintIcon } : null);
    }
  }

  function beginReaction(a: SpawnedMol, b: SpawnedMol, rx: Reaction) {
    const center = a.group.position.clone().add(b.group.position).multiplyScalar(0.5);
    a.grabbedBy = null;
    b.grabbedBy = null;
    a.reacting = true;
    b.reacting = true;
    pendingReactionRef.current = {
      a,
      b,
      rx,
      visual: reactionVisual(rx),
      center,
      startedAt: performance.now(),
    };
    if (lastHintLabelRef.current !== null) {
      lastHintLabelRef.current = null;
      setReactionHint(null);
    }
  }

  function advancePendingReaction(now: number) {
    const p = pendingReactionRef.current;
    const fx = effectsRef.current;
    if (!p || !fx) return;
    const t = (now - p.startedAt) / REACTION_WINDUP_MS;

    [p.a, p.b].forEach((m) => {
      m.group.position.lerp(p.center, 0.18);
      const shake = Math.sin(now * 0.05) * 0.04 * t;
      m.group.position.x += shake;
      m.group.rotation.y += 0.12;
      const s = m.baseScale * (1 - 0.35 * t);
      m.group.scale.setScalar(Math.max(0.05, s));
    });

    // Charge particles toward the centre — half rate compared to old impl
    // because they go through the shared effect manager.
    if (Math.random() < 0.35) {
      fx.spawnBurst(p.center.clone(), p.visual.particleColors[1], {
        count: lowSpecRef.current ? 4 : 6,
        size: 0.1,
        speed: 1.2,
        life: 0.5,
      });
    }

    if (t >= 1) {
      commitReaction(p);
      pendingReactionRef.current = null;
    }
  }

  function commitReaction(p: PendingReaction) {
    const scene = sceneRef.current;
    const fx = effectsRef.current;
    if (!scene || !fx) return;
    const { a, b, rx, visual, center } = p;

    scene.remove(a.group);
    scene.remove(b.group);
    spawnedRef.current = spawnedRef.current.filter((m) => m !== a && m !== b);
    syncSpawnedState();
    setTrashHot(false);

    const [c1, c2] = visual.particleColors;
    const lo = lowSpecRef.current;
    fx.spawnShockwave(center, c1);
    fx.spawnBurst(center, c1, {
      count: lo ? 36 : 70,
      size: 0.18,
      speed: 5.5,
      life: 1.2,
    });
    fx.spawnBurst(center, c2, {
      count: lo ? 22 : 45,
      size: 0.13,
      speed: 3.2,
      life: 1.0,
    });
    if (visual.kind === "combustion") {
      fx.spawnBurst(center, "#ffd166", {
        count: lo ? 20 : 40,
        size: 0.2,
        speed: 1.8,
        life: 1.5,
        gravity: -3,
      });
    }
    fx.spawnEquation(center, rx.equation);

    setFlash({
      color:
        visual.exothermic === true
          ? "rgba(255,138,80,0.28)"
          : visual.exothermic === false
            ? "rgba(110,160,255,0.26)"
            : "rgba(167,139,250,0.24)",
      key: performance.now(),
    });

    const productDefs = rx.products
      .map((pf) => moleculesRef.current.find((m) => m.formula === pf))
      .filter(Boolean) as Molecule[];

    productDefs.forEach((def, idx) => {
      const { group, labels } = buildMoleculeGroup(def, educationRef.current, lowSpecRef.current);
      const spread = (idx - (productDefs.length - 1) / 2) * 2.2;
      group.position.copy(center).add(new THREE.Vector3(spread, 0, 0));
      group.scale.setScalar(0.05);
      scene.add(group);
      spawnedRef.current.push({
        id: crypto.randomUUID(),
        formula: def.formula,
        group,
        labels,
        grabbedBy: null,
        baseScale: 1,
        spawnedAt: performance.now(),
        scaleIn: { start: performance.now(), duration: 420 },
      });
    });

    syncSpawnedState();
    onReactionRef.current(rx);
  }

  // ── UI ────────────────────────────────────────────────────────────────────

  const fpsClass = fps >= 50 ? "text-emerald-400" : fps >= 30 ? "text-amber-400" : "text-red-400";

  return (
    <div ref={wrapRef} className="relative h-full w-full overflow-hidden rounded-none">
      <video
        ref={videoRef}
        className="absolute inset-0 h-full w-full object-cover"
        style={{ transform: "scaleX(-1)" }}
        playsInline
        muted
      />
      {!arOn && (
        <div className="absolute inset-0 bg-background flex flex-col items-center justify-center overflow-hidden">
          <div className="absolute inset-0 bg-[linear-gradient(to_right,#80808012_1px,transparent_1px),linear-gradient(to_bottom,#80808012_1px,transparent_1px)] bg-[size:24px_24px]" />
          <div className="absolute inset-0 bg-[radial-gradient(circle_800px_at_50%_50%,transparent_0%,var(--background)_100%)]" />
          {!hasSpawnedMolecules && (
            <div className="text-center px-6 z-0 pointer-events-none select-none opacity-20 flex flex-col items-center">
              <div className="text-7xl mb-4 grayscale animate-float-slow">🧪</div>
              <h2 className="font-display text-2xl font-bold tracking-widest uppercase text-muted-foreground">
                Workspace
              </h2>
            </div>
          )}
        </div>
      )}
      <canvas
        ref={canvasRef}
        className="absolute inset-0 h-full w-full touch-none cursor-grab active:cursor-grabbing"
      />

      {/* Reaction flash */}
      {flash && (
        <div
          key={flash.key}
          className="pointer-events-none absolute inset-0 z-30 animate-reaction-flash"
          style={{
            background: `radial-gradient(circle at 50% 50%, ${flash.color}, transparent 70%)`,
          }}
        />
      )}

      {/* Reaction hint */}
      {reactionHint && (
        <div className="pointer-events-none absolute top-16 left-1/2 -translate-x-1/2 z-30 rounded-full bg-card/85 backdrop-blur-xl border border-primary/40 px-4 py-1.5 text-xs font-medium shadow-glow flex items-center gap-2">
          <span className="text-base">{reactionHint.icon}</span>
          <span className="text-foreground">Sắp xảy ra: {reactionHint.label}</span>
          <span className="text-muted-foreground hidden sm:inline">— đưa lại gần để phản ứng</span>
        </div>
      )}

      {!arOn && (
        <MoleculeInfoTooltip
          elementSymbol={hoveredAtom?.symbol ?? null}
          x={hoveredAtom?.x ?? 0}
          y={hoveredAtom?.y ?? 0}
          onClose={() => {
            hoveredElRef.current = null;
            setHoveredAtom(null);
          }}
        />
      )}

      {/* HUD pill */}
      <div className="absolute top-3 left-3 z-30 flex items-center gap-2 rounded-full bg-card/80 backdrop-blur-xl border border-border/50 px-3 py-1.5 text-xs font-medium shadow-soft pointer-events-none">
        {arOn ? (
          <span className={handCount > 0 ? "text-primary" : "text-muted-foreground"}>
            ✋ {handCount}
          </span>
        ) : (
          <span className="text-muted-foreground">🖱️ Sim</span>
        )}
        <span className="text-border">·</span>
        <span className="text-muted-foreground truncate max-w-[180px] sm:max-w-[260px]">
          {status}
        </span>
        {headTracking && arOn && (
          <>
            <span className="text-border">·</span>
            <span className={headActive ? "text-primary" : "text-muted-foreground animate-pulse"}>
              🧠 {headActive ? "3D" : "…"}
            </span>
          </>
        )}
        {showFps && (
          <>
            <span className="text-border">·</span>
            <span className={`font-mono ${fpsClass}`}>{fps} FPS</span>
          </>
        )}
      </div>

      {/* Drag-only trash zone — stays out of the way until you grab a molecule */}
      <div
        ref={trashRef}
        className={`pointer-events-auto absolute bottom-28 right-6 z-40 flex h-16 w-16 flex-col items-center justify-center rounded-2xl border backdrop-blur-xl shadow-2xl transition-all duration-300 ${
          isDraggingUI
            ? "translate-y-0 opacity-100 scale-100"
            : "translate-y-3 opacity-0 scale-90 pointer-events-none"
        } ${
          trashHot
            ? "scale-110 border-destructive bg-destructive/20 shadow-[0_0_24px_rgba(239,68,68,0.45)]"
            : "border-border/60 bg-card/85 hover:border-destructive/40 hover:bg-destructive/10"
        }`}
      >
        <Trash2
          className={`h-5 w-5 transition-colors ${trashHot ? "text-destructive" : "text-muted-foreground"}`}
          aria-hidden="true"
        />
        <div
          className={`mt-1 text-[9px] uppercase tracking-[0.25em] font-bold ${
            trashHot ? "text-destructive" : "text-muted-foreground"
          }`}
        >
          {trashHot ? "Thả" : "Xoá"}
        </div>
      </div>
    </div>
  );
}
