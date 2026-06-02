// /lab/ar — AR mode (camera + hand tracking)
// Tương tự chế độ mô phỏng nhưng arOn mặc định = true
import { createFileRoute, Link } from "@tanstack/react-router";
import { z } from "zod";
import { useState, useCallback, useEffect } from "react";
import { Check, Monitor, History, ChevronDown, ChevronUp, X } from "lucide-react";
import ARScene from "@/components/ARScene";
import ControlPanel from "@/components/ControlPanel";
import { useChemistryData } from "@/hooks/use-chemistry-data";
import { useVoiceCommands } from "@/hooks/use-voice-commands";
import { useIsMobile } from "@/hooks/use-mobile";
import { createAtomMolecule, resolveLabSpawn } from "@/lib/lab-spawn";
import { reactionVisual } from "@/lib/reaction-data";
import { getLessonById, type Lesson } from "@/lib/lessons-data";
import {
  missionMatchesReaction,
  missionMatchesSpawn,
  missionMatchesView,
} from "@/lib/lesson-missions";
import { appStore } from "@/store/app-store";
import { recordSpawn as contentRecordSpawn } from "@/lib/content-store";
import { toast } from "sonner";
import type { Molecule, Reaction } from "@/lib/chemistry";

const searchSchema = z.object({
  lesson: z.string().optional(),
  spawn: z.string().optional(),
  element: z.string().optional(),
});

export const Route = createFileRoute("/lab/ar")({
  validateSearch: searchSchema,
  head: () => ({
    meta: [
      { title: "AR Lab — ChemisARtry" },
      {
        name: "description",
        content: "Thí nghiệm hoá học AR: điều khiển phân tử bằng tay, kích hoạt phản ứng thật.",
      },
    ],
  }),
  component: LabARPage,
});

function LabARPage() {
  const { spawn: spawnParam, element: elementParam, lesson: lessonParam } = Route.useSearch();
  const { molecules, reactions, loading } = useChemistryData();
  const isMobile = useIsMobile();
  const [advisoryDismissed, setAdvisoryDismissed] = useState(false);

  const lesson = lessonParam ? getLessonById(lessonParam) : undefined;

  const [selected, setSelected] = useState<Molecule | null>(null);
  const [toSpawn, setToSpawn] = useState<Molecule | null>(null);
  const [resetSignal, setResetSignal] = useState(0);
  const [education, setEducation] = useState(false);
  const [arOn, setArOn] = useState(true);
  const [headTracking, setHeadTracking] = useState(false);
  const [lastReaction, setLastReaction] = useState<Reaction | null>(null);
  const [history, setHistory] = useState<Reaction[]>([]);
  // Theo dõi nhiệm vụ bài học đã hoàn thành (theo id mission).
  const [doneMissions, setDoneMissions] = useState<Set<string>>(new Set());
  const [spawnedFormulas, setSpawnedFormulas] = useState<Set<string>>(new Set());

  const handleVoice = useCallback((cmd: string) => {
    if (/reset|clear|remove/i.test(cmd)) setResetSignal((s) => s + 1);
    if (/education|label/i.test(cmd)) setEducation((v) => !v);
    if (/stop ar|camera off/i.test(cmd)) setArOn(false);
    if (/start ar|camera on/i.test(cmd)) setArOn(true);
    if (/3d|parallax|head|đầu/i.test(cmd)) setHeadTracking((v) => !v);
  }, []);
  useVoiceCommands(handleVoice);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const pendingSpawn = window.sessionStorage.getItem("chemisartry.pendingSpawn");
    if (!pendingSpawn || molecules.length === 0) return;

    try {
      const parsed = JSON.parse(pendingSpawn) as Molecule;
      if (parsed && Array.isArray(parsed.atoms) && Array.isArray(parsed.bonds)) {
        const toSelect = {
          ...parsed,
          id: parsed.id || `pubchem-${parsed.formula}`,
          formula: parsed.formula.trim(),
          name: parsed.name?.trim() || parsed.formula,
          description: parsed.description?.trim() || "",
          category: parsed.category?.trim() || "pubchem",
        } satisfies Molecule;

        setSelected(toSelect);
        setToSpawn(toSelect);
        window.sessionStorage.removeItem("chemisartry.pendingSpawn");
        return;
      }
    } catch {
      window.sessionStorage.removeItem("chemisartry.pendingSpawn");
    }
  }, [molecules]);

  useEffect(() => {
    if (spawnParam === "pubchem") return;

    const toSelect = resolveLabSpawn(molecules, spawnParam, elementParam);
    if (toSelect) {
      setSelected(toSelect);
      setToSpawn(toSelect); // auto-trigger spawn
    }
  }, [spawnParam, elementParam, molecules]);

  const handleReaction = useCallback(
    (r: Reaction) => {
      setLastReaction(r);
      // Bridge → App_State_Store → Content_Store (đếm phản ứng, streak, thành tích).
      appStore.pushReaction(r);

      // Thông báo phản ứng với phân loại (toả/thu nhiệt, loại phản ứng).
      const v = reactionVisual(r);
      const heat =
        v.exothermic === true ? "Toả nhiệt 🔥" : v.exothermic === false ? "Thu nhiệt ❄️" : "";
      toast.success(`${v.icon} ${v.label}`, {
        description: `${r.equation}${
          r.energy_kj != null ? `  ·  ΔH ≈ ${r.energy_kj} kJ/mol` : ""
        }${heat ? `  ·  ${heat}` : ""}`,
      });

      // Cập nhật history & nhiệm vụ một cách atomic để có reactedCount mới nhất.
      setHistory((prev) => {
        const newHistory = [r, ...prev].slice(0, 8);
        const reactedCount = prev.length + 1;
        if (lesson) {
          setDoneMissions((dm) => {
            const next = new Set(dm);
            for (const m of lesson.practice.missions) {
              if (next.has(m.id)) continue;
              if (missionMatchesReaction(m, r, reactedCount)) {
                next.add(m.id);
                appStore.completeMission(m.id);
                toast(`🎯 Hoàn thành: ${m.description}`);
              }
            }
            return next;
          });
        }
        return newHistory;
      });
    },
    [lesson],
  );

  // Preload phân tử mặc định của bài học (nếu mở từ tab Học tập).
  useEffect(() => {
    if (!lesson || molecules.length === 0) return;
    // Ghi nhận lesson context (mở bài, đếm streak) qua App_State_Store.
    appStore.enterLessonContext(lesson.id);
    const first = lesson.practice.defaultMolecules[0];
    if (!first) return;
    const m = resolveLabSpawn(molecules, first, undefined);
    if (m) setSelected(m);
    // Chỉ preload chọn chất đầu tiên, không tự spawn để tránh rối.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lesson?.id, molecules.length]);

  const markSpawned = useCallback(
    (formula: string) => {
      // Đếm phân tử đã tạo vào Content_Store (tiến độ/streak/thành tích).
      contentRecordSpawn(formula);
      setSpawnedFormulas((prev) => {
        const next = new Set(prev);
        next.add(formula);
        if (lesson) {
          setDoneMissions((dm) => {
            const nd = new Set(dm);
            for (const m of lesson.practice.missions) {
              if (nd.has(m.id)) continue;
              if (missionMatchesSpawn(m, formula, next.size) || missionMatchesView(m, formula)) {
                nd.add(m.id);
                appStore.completeMission(m.id);
                toast(`🎯 Hoàn thành: ${m.description}`);
              }
            }
            return nd;
          });
        }
        return next;
      });
    },
    [lesson],
  );

  // Cập nhật mission "view:X" khi user chọn 1 phân tử trong control panel.
  useEffect(() => {
    if (!lesson || !selected) return;
    setDoneMissions((prev) => {
      let mutated = prev;
      for (const m of lesson.practice.missions) {
        if (mutated.has(m.id)) continue;
        if (missionMatchesView(m, selected.formula)) {
          if (mutated === prev) mutated = new Set(prev);
          mutated.add(m.id);
          appStore.completeMission(m.id);
          toast(`🎯 Hoàn thành: ${m.description}`);
        }
      }
      return mutated;
    });
  }, [lesson, selected]);

  const spawn = useCallback(() => {
    if (selected) {
      setToSpawn(selected);
      markSpawned(selected.formula);
    }
  }, [selected, markSpawned]);

  return (
    <div className="relative w-full h-full overflow-hidden bg-black flex flex-col">
      {/* 3D / AR Scene Layer */}
      <main className="relative flex-1 z-0">
        {loading ? (
          <div className="absolute inset-0 flex items-center justify-center">
            <div className="text-white/70">Đang tải dữ liệu hoá học…</div>
          </div>
        ) : (
          <ARScene
            molecules={molecules}
            reactions={reactions}
            toSpawn={toSpawn}
            onSpawned={() => setToSpawn(null)}
            resetSignal={resetSignal}
            educationMode={education}
            onReaction={handleReaction}
            arOn={arOn}
            headTracking={headTracking}
          />
        )}
      </main>

      {/* UI Overlay Layer */}
      <div className="absolute inset-x-0 bottom-0 top-0 pointer-events-none z-10 flex flex-col p-4 md:p-6 justify-between">
        {/* Khuyến nghị dùng Mô phỏng 3D trên thiết bị di động (hiệu năng) */}
        {isMobile && !advisoryDismissed && (
          <div className="pointer-events-auto absolute inset-x-4 top-16 z-20 rounded-2xl border border-amber-500/40 bg-card/90 backdrop-blur-xl p-4 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="text-sm font-bold text-foreground">📱 Mẹo cho thiết bị di động</div>
                <p className="text-xs text-muted-foreground mt-1">
                  Trên điện thoại, chế độ Mô phỏng 3D thường mượt hơn.
                </p>
              </div>
              <button
                onClick={() => setAdvisoryDismissed(true)}
                className="shrink-0 size-7 rounded-full grid place-items-center text-muted-foreground hover:text-foreground hover:bg-muted/40"
                aria-label="Đóng gợi ý"
              >
                <X className="size-3.5" />
              </button>
            </div>
            <div className="flex items-center gap-2 mt-3">
              <Link
                to="/lab/sim"
                search={lessonParam ? { lesson: lessonParam } : {}}
                className="inline-flex items-center gap-1.5 rounded-full bg-gradient-primary text-primary-foreground text-xs font-bold px-4 py-2 shadow-glow"
              >
                <Monitor className="h-3.5 w-3.5" aria-hidden="true" /> Chuyển sang Mô phỏng 3D
              </Link>
              <button
                onClick={() => setAdvisoryDismissed(true)}
                className="text-xs text-muted-foreground hover:text-foreground px-3 py-2"
              >
                Vẫn dùng AR
              </button>
            </div>
          </div>
        )}

        {/* Reaction banner (Floating Top Center) */}
        {lastReaction && <ReactionBanner reaction={lastReaction} />}

        {/* Lesson objectives panel (top-left, below HUD pill) */}
        {lesson && <LessonObjectives lesson={lesson} done={doneMissions} />}

        {/* Top-right utility cluster: history + switch to sim */}
        <div className="pointer-events-auto absolute top-4 right-4 z-20 flex items-center gap-2">
          {history.length > 0 && <HistoryPopover history={history} />}
          <Link
            to="/lab/sim"
            search={lessonParam ? { lesson: lessonParam } : {}}
            className="inline-flex items-center gap-2 rounded-full bg-card/80 backdrop-blur-xl border border-border/50 px-4 py-2 text-sm font-medium shadow-soft hover:border-primary/50 transition-colors"
          >
            <Monitor className="h-4 w-4" aria-hidden="true" />
            <span className="hidden sm:inline">Mô phỏng 3D</span>
          </Link>
        </div>

        {/* Main Control Panel (takes remaining space and pointer-events-auto internally) */}
        <div className="flex-1 mt-4 relative">
          <ControlPanel
            molecules={molecules}
            reactions={reactions}
            selected={selected}
            onSelect={setSelected}
            onSpawn={spawn}
            onReset={() => setResetSignal((s) => s + 1)}
            education={education}
            onToggleEducation={setEducation}
            arOn={arOn}
            onToggleAr={() => setArOn((v) => !v)}
            headTracking={headTracking}
            onToggleHeadTracking={() => setHeadTracking((v) => !v)}
            lastReaction={lastReaction}
            onSpawnElement={(symbol) => {
              const toSelect = createAtomMolecule(symbol);
              if (toSelect) {
                setSelected(toSelect);
                setToSpawn(toSelect);
                markSpawned(toSelect.formula);
              }
            }}
          />
        </div>
      </div>
    </div>
  );
}

function ReactionBanner({ reaction }: { reaction: Reaction }) {
  const v = reactionVisual(reaction);
  const heatLabel =
    v.exothermic === true ? "Toả nhiệt" : v.exothermic === false ? "Thu nhiệt" : null;
  return (
    <div
      key={reaction.id}
      className={`pointer-events-auto absolute top-20 left-1/2 -translate-x-1/2 rounded-2xl border bg-card/85 backdrop-blur-xl px-5 py-3 text-sm flex items-center gap-4 shadow-xl animate-in fade-in slide-in-from-top-4 ${v.accentClass}`}
    >
      <span className="text-xl shrink-0">{v.icon}</span>
      <div className="min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="font-mono font-semibold text-foreground">{reaction.equation}</span>
          {heatLabel && (
            <span className="text-[10px] uppercase tracking-wider font-bold opacity-90">
              {heatLabel}
            </span>
          )}
        </div>
        <div className="text-[11px] text-muted-foreground mt-0.5 flex items-center gap-2">
          <span>{v.label}</span>
          {reaction.energy_kj != null && (
            <span className="font-mono">ΔH ≈ {reaction.energy_kj} kJ/mol</span>
          )}
        </div>
      </div>
      <Link
        to="/tools/reactions"
        className="text-xs text-primary hover:underline shrink-0 font-medium self-start"
      >
        Chi tiết →
      </Link>
    </div>
  );
}

// ── Lesson objectives ────────────────────────────────────────────────────

function LessonObjectives({ lesson, done }: { lesson: Lesson; done: Set<string> }) {
  const total = lesson.practice.missions.length;
  const completed = lesson.practice.missions.filter((m) => done.has(m.id)).length;
  const allDone = total > 0 && completed === total;
  const percent = total === 0 ? 0 : Math.round((completed / total) * 100);
  const [open, setOpen] = useState(true);

  return (
    <div className="pointer-events-auto absolute top-14 left-3 md:top-16 md:left-4 z-20 max-w-[260px] sm:max-w-[300px]">
      <button
        onClick={() => setOpen((v) => !v)}
        className="w-full text-left rounded-2xl border border-border/50 bg-card/85 backdrop-blur-xl p-3 shadow-soft hover:bg-card transition-colors"
      >
        <div className="flex items-center gap-2.5">
          <div className="size-9 shrink-0 rounded-xl bg-primary/15 text-primary grid place-items-center text-sm font-bold">
            {lesson.order}
          </div>
          <div className="flex-1 min-w-0">
            <div className="text-[10px] uppercase tracking-widest text-primary font-bold">
              Bài học
            </div>
            <div className="text-xs font-bold truncate">{lesson.title}</div>
          </div>
          {open ? (
            <ChevronUp className="size-4 text-muted-foreground shrink-0" />
          ) : (
            <ChevronDown className="size-4 text-muted-foreground shrink-0" />
          )}
        </div>

        <div className="mt-3 flex items-center gap-2">
          <div className="flex-1 h-1.5 rounded-full bg-muted/60 overflow-hidden">
            <div
              className="h-full bg-gradient-primary transition-all duration-500"
              style={{ width: `${percent}%` }}
            />
          </div>
          <span className="text-[10px] font-mono font-bold text-muted-foreground tabular-nums shrink-0">
            {completed}/{total}
          </span>
        </div>
      </button>

      {open && total > 0 && (
        <div className="mt-2 rounded-2xl border border-border/50 bg-card/85 backdrop-blur-xl p-3 shadow-soft space-y-1.5 max-h-[40vh] overflow-y-auto">
          {lesson.practice.missions.map((m) => {
            const ok = done.has(m.id);
            return (
              <div key={m.id} className="flex items-start gap-2 text-[11px]">
                <span
                  className={`mt-0.5 size-4 shrink-0 rounded-full border flex items-center justify-center ${
                    ok
                      ? "bg-primary border-primary text-primary-foreground"
                      : "border-muted-foreground/40"
                  }`}
                >
                  {ok && <Check className="size-3" />}
                </span>
                <span className={ok ? "text-muted-foreground line-through" : "text-foreground"}>
                  {m.description}
                </span>
              </div>
            );
          })}
          {allDone && (
            <Link
              to="/learn/lesson"
              search={{ lessonId: lesson.id }}
              className="mt-2 flex items-center justify-center gap-1.5 rounded-full bg-gradient-primary text-primary-foreground text-xs font-bold py-2 shadow-glow"
            >
              🎉 Quay lại bài học
            </Link>
          )}
        </div>
      )}
    </div>
  );
}

// ── Reaction history popover ──────────────────────────────────────────────

function HistoryPopover({ history }: { history: Reaction[] }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        className="inline-flex items-center gap-1.5 rounded-full bg-card/80 backdrop-blur-xl border border-border/50 px-3 py-2 text-sm font-medium shadow-soft hover:border-primary/50 transition-colors"
        aria-expanded={open}
        aria-label="Nhật ký phản ứng"
      >
        <History className="h-4 w-4" aria-hidden="true" />
        <span className="font-mono text-xs font-bold">{history.length}</span>
      </button>
      {open && (
        <>
          <button
            onClick={() => setOpen(false)}
            className="fixed inset-0 z-10 cursor-default"
            aria-hidden="true"
          />
          <div className="absolute right-0 top-full mt-2 w-72 rounded-2xl border border-border/50 bg-card/95 backdrop-blur-xl p-3 shadow-xl z-20">
            <div className="flex items-center justify-between mb-2 px-1">
              <div className="text-[10px] uppercase tracking-widest text-muted-foreground font-bold">
                Nhật ký phản ứng
              </div>
              <button
                onClick={() => setOpen(false)}
                className="size-6 rounded-full grid place-items-center text-muted-foreground hover:text-foreground hover:bg-muted/40"
                aria-label="Đóng"
              >
                <X className="size-3" />
              </button>
            </div>
            <div className="space-y-1.5 max-h-[50vh] overflow-y-auto">
              {history.map((r, i) => {
                const v = reactionVisual(r);
                return (
                  <div
                    key={`${r.id}-${i}`}
                    className={`rounded-xl border px-2.5 py-1.5 text-[11px] ${v.accentClass}`}
                  >
                    <div className="flex items-center gap-1.5">
                      <span>{v.icon}</span>
                      <span className="font-mono font-semibold text-foreground truncate">
                        {r.equation}
                      </span>
                    </div>
                    {r.energy_kj != null && (
                      <div className="text-[10px] text-muted-foreground mt-0.5 font-mono">
                        ΔH ≈ {r.energy_kj} kJ/mol
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

// ── Mission matching helpers ──────────────────────────────────────────────
// Centralised in `src/lib/lesson-missions.ts` and shared with the Sim Lab and
// the Lesson page so every surface marks the same missions complete.
