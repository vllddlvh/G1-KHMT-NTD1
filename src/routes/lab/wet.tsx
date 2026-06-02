// /lab/wet — Phòng thí nghiệm ướt 3D (ống nghiệm, thuốc thử, phản ứng quan sát).
import { createFileRoute, Link } from "@tanstack/react-router";
import { z } from "zod";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  FlaskConical,
  RotateCcw,
  Flame,
  X,
  Beaker,
  BookOpen,
  HelpCircle,
  MousePointerClick,
  Hand,
  Sparkles,
  ChevronRight,
  Volume2,
  VolumeX,
  Trash2,
  FlaskRound,
  Target,
  CheckCircle2,
  Thermometer,
  Droplets,
  Tornado,
  Keyboard,
  Mic,
  MicOff,
  Pipette,
  ArrowRightLeft,
  Eye,
  ListChecks,
} from "lucide-react";
import WetLabScene, { type TubeView } from "@/components/WetLabScene";
import {
  REAGENTS,
  approxPH,
  getReagent,
  isHazardousMix,
  type LabReaction,
  type Reagent,
} from "@/lib/lab-experiments";
import {
  LAB_CHALLENGES,
  CHALLENGE_CATEGORY_LABEL,
  challengeReactionId,
  getChallengeById,
} from "@/lib/lab-challenges";
import { setAudioEnabled, setVoiceEnabled, speak, isVoiceEnabled } from "@/lib/lab-audio";
import { recordWetReaction, completeChallenge } from "@/lib/content-store";
import { useContentStore } from "@/hooks/use-content-store";
import { appStore } from "@/store/app-store";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { toast } from "sonner";

const searchSchema = z.object({
  lesson: z.string().optional(),
  challenge: z.string().optional(),
});

export const Route = createFileRoute("/lab/wet")({
  validateSearch: searchSchema,
  head: () => ({
    meta: [
      { title: "Phòng thí nghiệm ướt 3D — ChemisARtry" },
      {
        name: "description",
        content:
          "Làm thí nghiệm hoá học 3D: rót thuốc thử vào ống nghiệm, quan sát kết tủa, sủi khí, đổi màu.",
      },
    ],
  }),
  component: WetLabPage,
});

type LogEntry = {
  id: string;
  tube: number;
  reaction: LabReaction;
};

const HAZARD_LABEL: Record<Reagent["hazard"], { text: string; cls: string }> = {
  low: { text: "An toàn", cls: "text-emerald-400" },
  corrosive: { text: "Ăn mòn", cls: "text-orange-400" },
  flammable: { text: "Dễ cháy", cls: "text-amber-400" },
  toxic: { text: "Độc", cls: "text-rose-400" },
};

const CATEGORY_LABEL: Record<Reagent["category"], string> = {
  acid: "Axit",
  base: "Bazơ",
  salt: "Muối",
  metal: "Kim loại",
  indicator: "Chất chỉ thị",
  oxidizer: "Chất oxi hoá",
  other: "Khác",
};

const CATEGORY_ORDER: Reagent["category"][] = [
  "acid",
  "base",
  "salt",
  "metal",
  "oxidizer",
  "indicator",
  "other",
];

const TUTORIAL_STORAGE_KEY = "chemisartry.wetlab.tutorialSeen";

function WetLabPage() {
  const { lesson: lessonParam, challenge: challengeParam } = Route.useSearch();
  const { state } = useContentStore();

  const [selectedReagent, setSelectedReagent] = useState<string | null>(null);
  const [activeTube, setActiveTube] = useState<number | null>(null);
  const [heatedTube, setHeatedTube] = useState<number | null>(null);
  const [resetSignal, setResetSignal] = useState(0);
  const [clearTubeSignal, setClearTubeSignal] = useState(0);
  const [tubes, setTubes] = useState<TubeView[]>([]);
  const [log, setLog] = useState<LogEntry[]>([]);
  const [lastReaction, setLastReaction] = useState<LabReaction | null>(null);
  const [showTutorial, setShowTutorial] = useState(false);
  const [soundOn, setSoundOn] = useState(true);
  const [voiceOn, setVoiceOn] = useState(false);
  // Thử thách đang theo đuổi (mở từ tab Học tập hoặc người dùng chọn).
  const [activeChallengeId, setActiveChallengeId] = useState<string | null>(challengeParam ?? null);
  // Toast-style overlay for the most recent reaction (richer than sonner).
  const [reactionToast, setReactionToast] = useState<LabReaction | null>(null);
  // Bộ lọc kệ hoá chất (chuỗi tìm kiếm).
  const [reagentQuery, setReagentQuery] = useState("");
  // Theo dõi vị trí chuột cho chip "Đang cầm" bay theo cursor.
  const [cursorPos, setCursorPos] = useState<{ x: number; y: number } | null>(null);
  // Tín hiệu khuấy ống đang chọn.
  const [stirSignal, setStirSignal] = useState(0);
  // Hiển thị overlay phím tắt.
  const [showShortcuts, setShowShortcuts] = useState(false);
  // Chế độ rót: "pour" = cả lọ; "pipette" = nhỏ giọt.
  const [pourMode, setPourMode] = useState<"pour" | "pipette">("pour");
  // Chuyển dung dịch giữa ống — index của ống nguồn (null = không trong mode này).
  const [transferSource, setTransferSource] = useState<number | null>(null);

  const completedChallenges = state.wetChallengesCompleted;

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!window.localStorage.getItem(TUTORIAL_STORAGE_KEY)) {
      setShowTutorial(true);
    }
  }, []);

  // Mở từ tab Học tập: ghi nhận lesson context (mở bài, đếm streak).
  useEffect(() => {
    if (lessonParam) appStore.enterLessonContext(lessonParam);
  }, [lessonParam]);

  // Đồng bộ thử thách từ query param.
  useEffect(() => {
    if (challengeParam) setActiveChallengeId(challengeParam);
  }, [challengeParam]);

  const closeTutorial = () => {
    setShowTutorial(false);
    if (typeof window !== "undefined") {
      window.localStorage.setItem(TUTORIAL_STORAGE_KEY, "1");
    }
  };

  const handleReaction = useCallback(
    (tube: number, reaction: LabReaction) => {
      setLastReaction(reaction);
      setReactionToast(reaction);
      setLog((prev) =>
        [{ id: `${reaction.id}-${Date.now()}`, tube, reaction }, ...prev].slice(0, 12),
      );
      // Ghi nhận vào Content_Store: cộng phản ứng + streak + thành tích + đã khám phá.
      recordWetReaction(reaction.id);
      // Voice over hiện tượng nếu user đã bật.
      if (isVoiceEnabled()) {
        speak(reaction.observation);
      }

      // Kiểm tra hoàn thành thử thách (bất kỳ thử thách nào khớp phản ứng này).
      for (const c of LAB_CHALLENGES) {
        if (challengeReactionId(c) === reaction.id && !completedChallenges.includes(c.id)) {
          completeChallenge(c.id);
          toast("🎯 Hoàn thành thử thách!", { description: c.title });
        }
      }
    },
    [completedChallenges],
  );

  // Auto-dismiss reaction toast after a few seconds.
  useEffect(() => {
    if (!reactionToast) return;
    const id = setTimeout(() => setReactionToast(null), 5500);
    return () => clearTimeout(id);
  }, [reactionToast]);

  // Track cursor position for the floating "Đang cầm" chip while a reagent is selected.
  useEffect(() => {
    if (!selectedReagent) {
      setCursorPos(null);
      return;
    }
    const onMove = (e: PointerEvent) => {
      setCursorPos({ x: e.clientX, y: e.clientY });
    };
    const onLeave = () => setCursorPos(null);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerleave", onLeave);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerleave", onLeave);
    };
  }, [selectedReagent]);

  // Phím tắt: S = khuấy, H = đun, R = đổ, Esc = bỏ chọn, ? = mở overlay phím tắt.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      )
        return;
      if (e.key === "?" || (e.key === "/" && e.shiftKey)) {
        setShowShortcuts((v) => !v);
        return;
      }
      if (e.key === "Escape") {
        setSelectedReagent(null);
        setShowShortcuts(false);
        return;
      }
      if (activeTube === null) return;
      if (e.key === "s" || e.key === "S") {
        setStirSignal((s) => s + 1);
      } else if (e.key === "h" || e.key === "H") {
        setHeatedTube((cur) => (cur === activeTube ? null : activeTube));
      } else if (e.key === "r" || e.key === "R") {
        setClearTubeSignal((s) => s + 1);
      } else if (e.key === "p" || e.key === "P") {
        setPourMode((m) => (m === "pour" ? "pipette" : "pour"));
      } else if (e.key === "t" || e.key === "T") {
        // T = transfer: chỉ kích hoạt nếu ống đang chọn có chất.
        const tube = tubes.find((x) => x.index === activeTube);
        if (tube && tube.contents.length > 0) {
          setTransferSource(activeTube);
          toast(`🧪 Chọn ống đích để chuyển từ ống ${activeTube + 1}`, { duration: 2200 });
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [activeTube, tubes]);

  const reset = () => {
    setResetSignal((s) => s + 1);
    setLastReaction(null);
    setHeatedTube(null);
  };

  const clearActiveTube = () => {
    if (activeTube === null) {
      toast.info("Hãy chọn một ống nghiệm để đổ bỏ.");
      return;
    }
    setClearTubeSignal((s) => s + 1);
    toast.success(`Đã đổ bỏ ống ${activeTube + 1}.`);
  };

  const selectedReagentObj = REAGENTS.find((r) => r.id === selectedReagent);
  const activeChallenge = activeChallengeId ? getChallengeById(activeChallengeId) : undefined;
  const activeChallengeDone = activeChallenge
    ? completedChallenges.includes(activeChallenge.id)
    : false;

  // Ống đang chọn (cho readout pH / nhiệt độ).
  const activeTubeView =
    activeTube !== null ? tubes.find((t) => t.index === activeTube) : undefined;

  // Chọn hoá chất: cảnh báo an toàn nếu trộn vào ống đang chứa cặp nguy hiểm.
  const handleSelectReagent = useCallback(
    (id: string | null) => {
      setSelectedReagent(id);
      if (!id) return;
      const picked = getReagent(id);
      const tubeView = activeTube !== null ? tubes.find((t) => t.index === activeTube) : undefined;
      if (!picked || !tubeView) return;
      for (const existingId of tubeView.contents) {
        const other = getReagent(existingId);
        if (other && isHazardousMix(picked, other)) {
          toast.warning("⚠️ Cảnh báo an toàn", {
            description: `Trộn ${picked.name} với ${other.name} có thể phản ứng mãnh liệt (toả nhiệt/bắn). Trong thực tế cần đồ bảo hộ.`,
          });
          break;
        }
      }
    },
    [activeTube, tubes],
  );

  const grouped = useMemo(() => {
    return CATEGORY_ORDER.map((cat) => ({
      cat,
      items: REAGENTS.filter((r) => r.category === cat),
    })).filter((g) => g.items.length > 0);
  }, []);

  return (
    <div className="relative h-full w-full overflow-hidden bg-gradient-to-b from-slate-950 via-slate-900 to-slate-950 text-foreground dark">
      {/* Scene */}
      <div className="absolute inset-0">
        <WetLabScene
          tubeCount={5}
          selectedReagent={selectedReagent}
          selectedReagentColor={selectedReagentObj?.color ?? null}
          heatedTube={heatedTube}
          activeTube={activeTube}
          onSelectTube={setActiveTube}
          onReaction={handleReaction}
          onTubesChange={setTubes}
          resetSignal={resetSignal}
          clearTubeSignal={clearTubeSignal}
          stirSignal={stirSignal}
          pourMode={pourMode}
          transferSource={transferSource}
          onTransferEnd={() => setTransferSource(null)}
        />
      </div>

      {/* Top bar */}
      <div className="absolute top-0 inset-x-0 p-4 flex items-center justify-between pointer-events-none">
        <div className="pointer-events-auto flex items-center gap-2 rounded-full bg-card/70 backdrop-blur-xl border border-white/10 px-4 py-2 shadow-xl">
          <Beaker className="h-4 w-4 text-primary" />
          <span className="font-display font-bold text-sm">Phòng thí nghiệm ướt 3D</span>
        </div>
        <div className="pointer-events-auto flex items-center gap-2">
          <Button
            onClick={() => {
              const next = !soundOn;
              setSoundOn(next);
              setAudioEnabled(next);
            }}
            variant="secondary"
            size="icon"
            className="rounded-full bg-card/70 backdrop-blur-xl border border-white/10"
            title={soundOn ? "Tắt âm thanh" : "Bật âm thanh"}
            aria-label={soundOn ? "Tắt âm thanh" : "Bật âm thanh"}
          >
            {soundOn ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
          </Button>
          <Button
            onClick={() => {
              const next = !voiceOn;
              setVoiceOn(next);
              setVoiceEnabled(next);
              if (!next && typeof window !== "undefined") {
                window.speechSynthesis?.cancel();
              }
            }}
            variant="secondary"
            size="icon"
            className={`rounded-full bg-card/70 backdrop-blur-xl border ${voiceOn ? "border-primary/60 text-primary" : "border-white/10"}`}
            title={voiceOn ? "Tắt giọng đọc" : "Bật giọng đọc tiếng Việt cho phản ứng"}
            aria-label={voiceOn ? "Tắt giọng đọc" : "Bật giọng đọc"}
          >
            {voiceOn ? <Mic className="h-4 w-4" /> : <MicOff className="h-4 w-4" />}
          </Button>
          <Button
            onClick={() => setShowTutorial(true)}
            variant="secondary"
            size="sm"
            className="rounded-full bg-card/70 backdrop-blur-xl border border-white/10"
          >
            <HelpCircle className="h-4 w-4 mr-1.5" />{" "}
            <span className="hidden sm:inline">Hướng dẫn</span>
          </Button>
          <Sheet>
            <SheetTrigger asChild>
              <Button
                variant="secondary"
                size="sm"
                className="rounded-full bg-card/70 backdrop-blur-xl border border-white/10"
              >
                <Target className="h-4 w-4 mr-1.5" />{" "}
                <span className="hidden sm:inline">
                  Thử thách ({completedChallenges.length}/{LAB_CHALLENGES.length})
                </span>
                <span className="sm:hidden">
                  {completedChallenges.length}/{LAB_CHALLENGES.length}
                </span>
              </Button>
            </SheetTrigger>
            <SheetContent side="right" className="w-[340px] p-0 flex flex-col">
              <SheetHeader className="px-4 pt-4 pb-2">
                <SheetTitle className="text-sm flex items-center gap-2">
                  <Target className="h-4 w-4 text-primary" /> Thử thách Lab ướt
                </SheetTitle>
              </SheetHeader>
              <div className="flex-1 overflow-y-auto p-3 space-y-2">
                <ChallengeList
                  completed={completedChallenges}
                  activeId={activeChallengeId}
                  onPick={(id) => setActiveChallengeId((cur) => (cur === id ? null : id))}
                />
              </div>
            </SheetContent>
          </Sheet>
          <Button
            onClick={() => {
              if (activeTube === null) {
                toast.info("Hãy chọn một ống nghiệm để khuấy.");
                return;
              }
              setStirSignal((s) => s + 1);
            }}
            variant="secondary"
            size="sm"
            className="rounded-full bg-card/70 backdrop-blur-xl border border-white/10"
            title="Khuấy ống đang chọn (S)"
          >
            <Tornado className="h-4 w-4 mr-1.5" /> <span className="hidden sm:inline">Khuấy</span>
          </Button>
          <Button
            onClick={clearActiveTube}
            variant="secondary"
            size="sm"
            className="rounded-full bg-card/70 backdrop-blur-xl border border-white/10"
            title="Đổ bỏ ống đang chọn (R)"
          >
            <Trash2 className="h-4 w-4 mr-1.5" /> <span className="hidden sm:inline">Đổ ống</span>
          </Button>
          <Button
            onClick={reset}
            variant="secondary"
            size="sm"
            className="rounded-full bg-card/70 backdrop-blur-xl border border-white/10"
          >
            <RotateCcw className="h-4 w-4 mr-1.5" />{" "}
            <span className="hidden sm:inline">Rửa tất cả</span>
          </Button>
          <Button
            onClick={() => setShowShortcuts(true)}
            variant="ghost"
            size="icon"
            className="rounded-full bg-card/70 backdrop-blur-xl border border-white/10"
            title="Phím tắt (?)"
          >
            <Keyboard className="h-4 w-4" />
          </Button>
          <Button
            asChild
            variant="ghost"
            size="icon"
            className="rounded-full bg-card/70 backdrop-blur-xl border border-white/10"
          >
            <Link to="/dashboard" search={{ tab: "lab" }} aria-label="Đóng phòng thí nghiệm">
              <X className="h-4 w-4" />
            </Link>
          </Button>
        </div>
      </div>

      {/* Active challenge banner (top center) */}
      {activeChallenge && (
        <div className="absolute top-20 left-1/2 -translate-x-1/2 z-20 pointer-events-auto w-[min(92vw,30rem)]">
          <div
            className={`rounded-2xl border backdrop-blur-xl px-4 py-3 shadow-xl flex items-start gap-3 ${
              activeChallengeDone
                ? "bg-emerald-500/15 border-emerald-400/40"
                : "bg-card/80 border-primary/40"
            }`}
          >
            <span className="text-xl shrink-0">{activeChallenge.icon}</span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="text-[10px] uppercase tracking-wider font-bold text-primary">
                  Thử thách
                </span>
                {activeChallengeDone && (
                  <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-400">
                    <CheckCircle2 className="h-3 w-3" /> Hoàn thành
                  </span>
                )}
                {activeChallenge.requiresHeat && !activeChallengeDone && (
                  <span className="inline-flex items-center gap-1 text-[10px] font-bold text-orange-300">
                    <Flame className="h-3 w-3" /> Cần đun
                  </span>
                )}
              </div>
              <div className="text-sm font-bold text-foreground truncate">
                {activeChallenge.title}
              </div>
              <div className="text-[11px] text-muted-foreground mt-0.5 leading-snug">
                {activeChallengeDone ? activeChallenge.goal : `💡 ${activeChallenge.hint}`}
              </div>
              {/* Reagent checklist (mini progress) — bấm để chọn nhanh chất kế tiếp */}
              {!activeChallengeDone && (
                <div className="mt-2 flex items-center gap-1.5 flex-wrap">
                  {activeChallenge.reactants.map((rid) => {
                    const r = getReagent(rid);
                    if (!r) return null;
                    const inAnyTube = tubes.some((t) => t.contents.includes(rid));
                    const isSelected = selectedReagent === rid;
                    return (
                      <button
                        key={rid}
                        onClick={() => handleSelectReagent(isSelected ? null : rid)}
                        className={`inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-mono font-bold transition-all hover:scale-105 ${
                          inAnyTube
                            ? "border-emerald-400/40 bg-emerald-500/10 text-emerald-300"
                            : isSelected
                              ? "border-primary bg-primary/20 text-primary shadow-glow"
                              : "border-primary/30 bg-primary/5 text-foreground hover:border-primary/60 animate-pulse"
                        }`}
                        title={inAnyTube ? `Đã có ${r.name}` : `Chọn ${r.name}`}
                      >
                        <span
                          className="size-2 rounded-full shrink-0"
                          style={{ background: r.color }}
                        />
                        {r.formula}
                        {inAnyTube && <CheckCircle2 className="size-2.5" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
            <button
              onClick={() => setActiveChallengeId(null)}
              className="text-muted-foreground hover:text-foreground shrink-0"
              aria-label="Bỏ chọn thử thách"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Reagent shelf (left) — desktop */}
      <aside className="hidden md:flex absolute left-4 top-20 bottom-4 w-64 rounded-2xl bg-card/70 backdrop-blur-xl border border-white/10 shadow-2xl flex-col pointer-events-auto overflow-hidden">
        <div className="px-3 pt-3 pb-2 border-b border-white/10">
          <div className="text-[10px] uppercase tracking-widest text-primary font-bold">
            Kệ hoá chất
          </div>
          <div className="text-[10px] text-muted-foreground mt-0.5">
            Chọn 1 chất → bấm vào ống để rót
          </div>
        </div>
        <div className="flex-1 overflow-y-auto [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none] p-3 space-y-3">
          <ReagentShelf
            grouped={grouped}
            selectedReagent={selectedReagent}
            onSelect={handleSelectReagent}
            query={reagentQuery}
            onQueryChange={setReagentQuery}
          />
        </div>
      </aside>

      {/* Mobile control bar (below md): mở kệ hoá chất + bảng quan sát */}
      <div className="md:hidden absolute left-3 top-20 z-20 flex flex-col gap-2 pointer-events-auto">
        <Sheet>
          <SheetTrigger asChild>
            <Button
              size="sm"
              className="rounded-full bg-card/80 backdrop-blur-xl border border-white/10 shadow-xl"
            >
              <FlaskRound className="h-4 w-4 mr-1.5" /> Hoá chất
            </Button>
          </SheetTrigger>
          <SheetContent side="left" className="w-[300px] p-0 flex flex-col">
            <SheetHeader className="px-4 pt-4 pb-2">
              <SheetTitle className="text-sm">Kệ hoá chất</SheetTitle>
            </SheetHeader>
            <div className="flex-1 overflow-y-auto p-3 space-y-3">
              <ReagentShelf
                grouped={grouped}
                selectedReagent={selectedReagent}
                onSelect={handleSelectReagent}
                query={reagentQuery}
                onQueryChange={setReagentQuery}
              />
            </div>
          </SheetContent>
        </Sheet>
        <Sheet>
          <SheetTrigger asChild>
            <Button
              size="sm"
              variant="secondary"
              className="rounded-full bg-card/80 backdrop-blur-xl border border-white/10 shadow-xl"
            >
              <BookOpen className="h-4 w-4 mr-1.5" /> Quan sát
            </Button>
          </SheetTrigger>
          <SheetContent side="right" className="w-[340px] p-0 flex flex-col">
            <SheetHeader className="px-4 pt-4 pb-2">
              <SheetTitle className="text-sm">Quan sát & giải thích</SheetTitle>
            </SheetHeader>
            <div className="flex-1 overflow-hidden">
              <ObservationTabs lastReaction={lastReaction} log={log} />
            </div>
          </SheetContent>
        </Sheet>
      </div>

      {/* Floating "Đang cầm" reagent chip — follows cursor for clearer feedback. */}
      {selectedReagentObj && cursorPos && (
        <div
          className="fixed z-30 pointer-events-none"
          style={{
            left: cursorPos.x + 18,
            top: cursorPos.y + 18,
          }}
        >
          <div className="rounded-2xl bg-primary/15 border border-primary/40 backdrop-blur-xl p-2.5 shadow-glow flex items-center gap-2 animate-in fade-in zoom-in-95">
            <span
              className="h-7 w-7 rounded-lg border border-white/20 shadow-inner shrink-0"
              style={{ background: selectedReagentObj.color }}
            />
            <div className="min-w-0">
              <div className="text-[9px] uppercase tracking-wider text-primary font-bold">
                Đang cầm
              </div>
              <div className="text-xs font-bold leading-tight">{selectedReagentObj.name}</div>
              <div className="text-[10px] font-mono text-muted-foreground">
                {selectedReagentObj.formula}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Đo lường ống đang chọn (pH + trạng thái nhiệt) */}
      {activeTubeView && activeTubeView.contents.length > 0 && (
        <TubeReadout
          tube={activeTubeView}
          heated={heatedTube === activeTubeView.index}
          lastReaction={lastReaction}
        />
      )}

      {/* Mode toolbar (bottom-left) — pour vs pipette + transfer mode */}
      <div className="absolute bottom-4 left-4 z-20 pointer-events-auto md:left-72 lg:left-72">
        <div className="flex items-center gap-1 rounded-full bg-card/85 backdrop-blur-xl border border-white/10 p-1 shadow-xl">
          <button
            onClick={() => setPourMode("pour")}
            className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold transition-all ${
              pourMode === "pour"
                ? "bg-primary text-primary-foreground shadow-glow"
                : "text-muted-foreground hover:text-foreground hover:bg-muted/40"
            }`}
            title="Rót cả lọ — tăng 0.3 mỗi lần"
          >
            <FlaskRound className="h-3.5 w-3.5" /> Rót lọ
          </button>
          <button
            onClick={() => setPourMode("pipette")}
            className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold transition-all ${
              pourMode === "pipette"
                ? "bg-primary text-primary-foreground shadow-glow"
                : "text-muted-foreground hover:text-foreground hover:bg-muted/40"
            }`}
            title="Pipette — nhỏ giọt nhỏ (~5%) cho điều chỉnh tinh"
          >
            <Pipette className="h-3.5 w-3.5" /> Pipette
          </button>
          <span className="w-px h-5 bg-white/10 mx-0.5" aria-hidden="true" />
          <button
            onClick={() => {
              if (activeTube === null) {
                toast.info("Chọn ống nguồn (đã có chất) trước khi chuyển.");
                return;
              }
              const t = tubes.find((x) => x.index === activeTube);
              if (!t || t.contents.length === 0) {
                toast.info("Ống đang chọn không có chất để chuyển.");
                return;
              }
              setTransferSource(activeTube);
              toast(`🧪 Chọn ống đích để chuyển từ ống ${activeTube + 1}`, {
                duration: 2200,
              });
            }}
            className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold transition-all ${
              transferSource !== null
                ? "bg-amber-400/20 text-amber-300 border border-amber-400/40 animate-pulse"
                : "text-muted-foreground hover:text-foreground hover:bg-muted/40"
            }`}
            title="Chuyển dung dịch sang ống khác"
          >
            <ArrowRightLeft className="h-3.5 w-3.5" />
            {transferSource !== null ? `Đang chuyển ống ${transferSource + 1}` : "Chuyển"}
          </button>
          {transferSource !== null && (
            <button
              onClick={() => setTransferSource(null)}
              className="size-7 rounded-full grid place-items-center text-muted-foreground hover:text-foreground hover:bg-muted/40"
              aria-label="Huỷ chuyển"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Tubes status + heat controls (bottom center) */}
      <div className="absolute bottom-4 left-1/2 -translate-x-1/2 pointer-events-auto max-w-[calc(100vw-1.5rem)]">
        <div className="flex items-end gap-2.5 rounded-2xl bg-card/70 backdrop-blur-xl border border-white/10 px-4 py-3 shadow-2xl overflow-x-auto [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
          {tubes.map((t) => {
            const isActive = activeTube === t.index;
            return (
              <div key={t.index} className="flex flex-col items-center gap-1.5 w-24 shrink-0">
                <button
                  onClick={() => setActiveTube(isActive ? null : t.index)}
                  className={`w-full rounded-lg border px-2 py-1.5 text-center transition-all ${
                    isActive
                      ? "border-primary bg-primary/15 shadow-glow"
                      : "border-white/10 bg-background/40 hover:border-primary/40"
                  }`}
                >
                  <div className="text-[10px] uppercase tracking-wider text-muted-foreground">
                    Ống {t.index + 1}
                  </div>
                  <div
                    className={`text-[11px] font-mono font-semibold truncate h-4 ${
                      t.label ? "text-foreground" : "text-muted-foreground/40"
                    }`}
                  >
                    {t.label || "trống"}
                  </div>
                </button>
                <button
                  onClick={() => setHeatedTube(heatedTube === t.index ? null : t.index)}
                  className={`flex items-center gap-1 rounded-full px-2 py-1 text-[10px] font-medium transition-all ${
                    heatedTube === t.index
                      ? "bg-orange-500/30 text-orange-300 border border-orange-400/40 animate-pulse-glow"
                      : "bg-background/40 text-muted-foreground border border-white/10 hover:border-orange-400/30"
                  }`}
                  title="Đun nóng bằng đèn cồn"
                >
                  <Flame className="h-3 w-3" /> {heatedTube === t.index ? "Đang đun" : "Đun"}
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* Observation panel (right) — desktop, with tabs */}
      <aside className="hidden md:flex absolute right-4 top-20 bottom-4 w-80 rounded-2xl bg-card/70 backdrop-blur-xl border border-white/10 shadow-2xl flex-col pointer-events-auto overflow-hidden">
        <ObservationTabs lastReaction={lastReaction} log={log} />
      </aside>

      {/* Reaction popup card (rich, replaces sonner toast for the main hit) */}
      {reactionToast && (
        <ReactionPopup reaction={reactionToast} onClose={() => setReactionToast(null)} />
      )}

      {/* Empty-state hint */}
      {!showTutorial && tubes.every((t) => t.contents.length === 0) && log.length === 0 && (
        <>
          <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none text-center opacity-80">
            <FlaskConical className="h-12 w-12 mx-auto text-primary mb-3 animate-float-slow drop-shadow-[0_0_18px_rgba(45,212,191,0.4)]" />
            <div className="text-sm font-bold">Hãy bắt đầu thí nghiệm</div>
            <div className="text-xs text-muted-foreground mt-1">
              {selectedReagent
                ? "Bấm vào ống nghiệm bên dưới để rót →"
                : "Chọn hoá chất ở kệ ← rồi rót vào ống nghiệm"}
            </div>
          </div>
          {/* Arrow chỉ vào kệ hoá chất bên trái khi chưa chọn chất nào. */}
          {!selectedReagent && (
            <div className="hidden md:block absolute top-1/2 left-72 -translate-y-1/2 pointer-events-none text-primary/70 text-3xl animate-bounce-x">
              ←
            </div>
          )}
        </>
      )}

      {/* Tutorial overlay */}
      {showTutorial && <TutorialOverlay onClose={closeTutorial} />}

      {/* Shortcuts overlay */}
      {showShortcuts && <ShortcutsOverlay onClose={() => setShowShortcuts(false)} />}
    </div>
  );
}

// ── Reusable panels (desktop aside + mobile sheet) ──────────────────────────

type ReagentGroup = { cat: Reagent["category"]; items: Reagent[] };

function ReagentShelf({
  grouped,
  selectedReagent,
  onSelect,
  query,
  onQueryChange,
}: {
  grouped: ReagentGroup[];
  selectedReagent: string | null;
  onSelect: (id: string | null) => void;
  query: string;
  onQueryChange: (q: string) => void;
}) {
  const norm = query.trim().toLowerCase();
  const filtered = norm
    ? grouped
        .map((g) => ({
          ...g,
          items: g.items.filter(
            (r) =>
              r.name.toLowerCase().includes(norm) ||
              r.formula.toLowerCase().includes(norm) ||
              r.description.toLowerCase().includes(norm),
          ),
        }))
        .filter((g) => g.items.length > 0)
    : grouped;
  const totalMatches = filtered.reduce((s, g) => s + g.items.length, 0);

  return (
    <>
      <div className="relative">
        <input
          type="text"
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          placeholder="Tìm hoá chất..."
          className="w-full rounded-xl bg-background/50 border border-white/10 px-3 py-2 text-xs placeholder:text-muted-foreground/60 focus:outline-none focus:border-primary/50 transition-colors"
        />
        {query && (
          <button
            onClick={() => onQueryChange("")}
            className="absolute right-2 top-1/2 -translate-y-1/2 size-5 rounded-full grid place-items-center text-muted-foreground hover:text-foreground"
            aria-label="Xoá tìm kiếm"
          >
            <X className="h-3 w-3" />
          </button>
        )}
      </div>
      {norm && totalMatches === 0 && (
        <div className="text-[11px] text-muted-foreground italic text-center py-4">
          Không tìm thấy hoá chất khớp.
        </div>
      )}
      {filtered.map((group) => (
        <div key={group.cat}>
          <div className="text-[9px] uppercase tracking-wider text-muted-foreground/70 font-bold mb-1.5 px-1">
            {CATEGORY_LABEL[group.cat]}
          </div>
          <div className="space-y-1.5">
            {group.items.map((r) => {
              const active = selectedReagent === r.id;
              const hz = HAZARD_LABEL[r.hazard];
              return (
                <button
                  key={r.id}
                  onClick={() => onSelect(active ? null : r.id)}
                  className={`w-full flex items-center gap-2.5 rounded-xl border p-2 text-left transition-all ${
                    active
                      ? "border-primary bg-primary/20 shadow-glow"
                      : "border-white/5 bg-background/40 hover:border-primary/40 hover:bg-background/60"
                  }`}
                >
                  <span
                    className="h-7 w-7 rounded-lg shrink-0 border border-white/20 shadow-inner"
                    style={{ background: r.color }}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block text-xs font-semibold truncate">{r.name}</span>
                    <span className="block text-[10px] font-mono text-muted-foreground">
                      {r.formula} · <span className={hz.cls}>{hz.text}</span>
                    </span>
                  </span>
                  {active && <ChevronRight className="h-3.5 w-3.5 text-primary shrink-0" />}
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </>
  );
}

function ObservationTabs({
  lastReaction,
  log,
}: {
  lastReaction: LabReaction | null;
  log: LogEntry[];
}) {
  const [tab, setTab] = useState<"observe" | "log">("observe");
  return (
    <div className="flex flex-col h-full">
      {/* Tab header */}
      <div className="flex items-center gap-1 p-1 m-3 rounded-2xl bg-background/40 border border-white/10">
        <button
          onClick={() => setTab("observe")}
          className={`flex-1 flex items-center justify-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition-all ${
            tab === "observe"
              ? "bg-primary text-primary-foreground shadow-glow"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          <Eye className="h-3.5 w-3.5" /> Quan sát
        </button>
        <button
          onClick={() => setTab("log")}
          className={`flex-1 flex items-center justify-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition-all ${
            tab === "log"
              ? "bg-primary text-primary-foreground shadow-glow"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          <ListChecks className="h-3.5 w-3.5" /> Nhật ký
          {log.length > 0 && (
            <span className="ml-1 inline-flex items-center justify-center rounded-full bg-primary/20 text-primary text-[10px] font-mono font-bold min-w-[18px] h-[18px] px-1">
              {log.length}
            </span>
          )}
        </button>
      </div>

      <div className="flex-1 min-h-0 overflow-hidden px-4 pb-4">
        {tab === "observe" ? (
          <div className="h-full overflow-y-auto [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
            {lastReaction ? (
              <div className="rounded-xl bg-background/50 border border-white/10 p-3">
                <div className="font-mono text-sm font-bold text-primary break-words">
                  {lastReaction.equation}
                </div>
                <div className="mt-2 text-xs leading-relaxed">
                  <span className="text-primary font-semibold">Hiện tượng: </span>
                  {lastReaction.observation}
                </div>
                <div className="mt-1.5 text-[11px] text-muted-foreground leading-relaxed">
                  <span className="font-semibold text-foreground">Giải thích: </span>
                  {lastReaction.explanation}
                </div>
                {/* Effect preview */}
                <div className="mt-3 pt-3 border-t border-white/10 flex items-center gap-1.5 flex-wrap">
                  {lastReaction.effect.precipitate && <Badge text="Kết tủa" emoji="🟦" />}
                  {lastReaction.effect.gas && <Badge text="Sủi khí" emoji="🫧" />}
                  {lastReaction.effect.smoke && <Badge text="Khói" emoji="💨" />}
                  {lastReaction.effect.temperature === "hot" && (
                    <Badge text="Toả nhiệt" emoji="🔥" />
                  )}
                  {lastReaction.effect.temperature === "cold" && (
                    <Badge text="Thu nhiệt" emoji="❄️" />
                  )}
                  {lastReaction.effect.colorChange && <Badge text="Đổi màu" emoji="🎨" />}
                  {lastReaction.effect.glow && <Badge text="Phát sáng" emoji="✨" />}
                </div>
                <button
                  onClick={() => speak(`${lastReaction.observation} ${lastReaction.explanation}`)}
                  className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-primary/15 hover:bg-primary/25 border border-primary/30 px-3 py-1 text-[11px] font-bold text-primary transition-colors"
                >
                  <Mic className="h-3 w-3" /> Đọc lại bằng giọng nói
                </button>
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-white/10 p-6 text-center text-xs text-muted-foreground">
                <Sparkles className="h-6 w-6 mx-auto text-primary/40 mb-2" />
                Chọn một hoá chất ở kệ trái, rồi bấm vào ống nghiệm để rót và quan sát phản ứng.
              </div>
            )}

            <div className="mt-4 pt-3 border-t border-white/10 text-[10px] text-muted-foreground leading-relaxed">
              💡 <strong>Mẹo:</strong> HCl + đá vôi (CaCO₃) → sủi bọt; CuSO₄ + NaOH → kết tủa xanh;
              Pb(NO₃)₂ + KI → "mưa vàng"; iốt + hồ tinh bột → xanh tím.
            </div>
          </div>
        ) : (
          <div className="h-full overflow-y-auto [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none] space-y-1.5">
            {log.length === 0 ? (
              <div className="rounded-xl border border-dashed border-white/10 p-6 text-center text-xs text-muted-foreground">
                <ListChecks className="h-6 w-6 mx-auto text-muted-foreground/40 mb-2" />
                Chưa có phản ứng nào trong phiên này.
              </div>
            ) : (
              log.map((entry) => (
                <div
                  key={entry.id}
                  className="rounded-xl bg-background/40 border border-white/5 px-3 py-2"
                >
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="text-[10px] uppercase tracking-wider text-muted-foreground font-bold">
                      Ống {entry.tube + 1}
                    </span>
                    <button
                      onClick={() => speak(entry.reaction.observation)}
                      className="size-5 rounded-full grid place-items-center text-muted-foreground hover:text-primary"
                      aria-label="Đọc lại"
                      title="Đọc lại hiện tượng"
                    >
                      <Mic className="h-3 w-3" />
                    </button>
                  </div>
                  <div className="text-[12px] font-mono font-bold text-foreground break-words">
                    {entry.reaction.equation}
                  </div>
                  <div className="text-[11px] text-muted-foreground mt-0.5">
                    {entry.reaction.observation}
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function ObservationPanel({
  lastReaction,
  log,
}: {
  lastReaction: LabReaction | null;
  log: LogEntry[];
}) {
  return (
    <>
      {lastReaction ? (
        <div className="rounded-xl bg-background/50 border border-white/10 p-3">
          <div className="font-mono text-sm font-bold text-primary break-words">
            {lastReaction.equation}
          </div>
          <div className="mt-2 text-xs leading-relaxed">
            <span className="text-primary font-semibold">Hiện tượng: </span>
            {lastReaction.observation}
          </div>
          <div className="mt-1.5 text-[11px] text-muted-foreground leading-relaxed">
            <span className="font-semibold text-foreground">Giải thích: </span>
            {lastReaction.explanation}
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-dashed border-white/10 p-4 text-center text-xs text-muted-foreground">
          Chọn một hoá chất ở kệ trái, rồi bấm vào ống nghiệm để rót và quan sát phản ứng.
        </div>
      )}

      {/* Experiment log */}
      <div className="mt-4 flex-1 min-h-0 flex flex-col">
        <div className="text-[10px] uppercase tracking-widest text-muted-foreground font-semibold mb-2">
          Nhật ký thí nghiệm ({log.length})
        </div>
        <div className="flex-1 overflow-y-auto [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none] space-y-1.5">
          {log.map((entry) => (
            <div
              key={entry.id}
              className="rounded-lg bg-background/40 border border-white/5 px-2.5 py-1.5"
            >
              <div className="text-[11px] font-mono font-semibold text-foreground break-words">
                {entry.reaction.equation}
              </div>
              <div className="text-[10px] text-muted-foreground">
                Ống {entry.tube + 1} · {entry.reaction.observation}
              </div>
            </div>
          ))}
          {log.length === 0 && (
            <div className="text-[11px] text-muted-foreground/60 italic">Chưa có phản ứng nào.</div>
          )}
        </div>
      </div>

      <div className="mt-3 pt-3 border-t border-white/10 text-[10px] text-muted-foreground leading-relaxed">
        💡 Gợi ý: HCl + đá vôi (CaCO₃) → sủi bọt; CuSO₄ + NaOH → kết tủa xanh; Pb(NO₃)₂ + KI → "mưa
        vàng"; iốt + hồ tinh bột → xanh tím.
      </div>
    </>
  );
}

// ── Reaction popup card ─────────────────────────────────────────────────────
// Bigger, more informative than a sonner toast — shows the equation, observation
// and explanation inline with the reaction's signature visual cues.

function ReactionPopup({ reaction, onClose }: { reaction: LabReaction; onClose: () => void }) {
  const eff = reaction.effect;
  const intensity = eff.intensity ?? "gentle";
  // Pick a visual accent based on the dominant effect.
  const accent = eff.precipitate
    ? "border-blue-400/50 bg-blue-500/10"
    : eff.gas
      ? "border-cyan-400/50 bg-cyan-500/10"
      : eff.temperature === "hot"
        ? "border-orange-400/50 bg-orange-500/10"
        : eff.temperature === "cold"
          ? "border-sky-400/50 bg-sky-500/10"
          : eff.colorChange
            ? "border-violet-400/50 bg-violet-500/10"
            : "border-primary/40 bg-card/85";

  const intensityLabel: Record<string, { text: string; cls: string }> = {
    gentle: { text: "Nhẹ", cls: "text-muted-foreground" },
    vigorous: { text: "Mạnh", cls: "text-orange-300" },
    violent: { text: "Dữ dội", cls: "text-rose-400" },
  };
  const il = intensityLabel[intensity] ?? intensityLabel.gentle;

  return (
    <div className="absolute top-32 left-1/2 -translate-x-1/2 z-30 pointer-events-auto w-[min(94vw,28rem)] animate-in fade-in slide-in-from-top-3 duration-300">
      <div className={`rounded-2xl border backdrop-blur-xl p-4 shadow-2xl ${accent}`}>
        <div className="flex items-start justify-between gap-3 mb-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-xl shrink-0">🧪</span>
            <div className="min-w-0">
              <div className="text-[10px] uppercase tracking-widest font-bold text-primary">
                Phản ứng xảy ra
              </div>
              <div className="font-mono text-sm font-bold text-foreground break-words">
                {reaction.equation}
              </div>
            </div>
          </div>
          <button
            onClick={onClose}
            className="size-7 shrink-0 rounded-full grid place-items-center text-muted-foreground hover:text-foreground hover:bg-muted/40"
            aria-label="Đóng"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        <p className="text-xs text-foreground leading-relaxed">
          <span className="font-bold">Hiện tượng: </span>
          {reaction.observation}
        </p>
        <p className="text-[11px] text-muted-foreground mt-1.5 leading-relaxed">
          <span className="font-bold">Vì sao: </span>
          {reaction.explanation}
        </p>

        {/* Effect badges */}
        <div className="flex items-center gap-1.5 mt-3 flex-wrap">
          {eff.precipitate && <Badge text="Kết tủa" emoji="🟦" />}
          {eff.gas && <Badge text="Sủi khí" emoji="🫧" />}
          {eff.smoke && <Badge text="Khói" emoji="💨" />}
          {eff.temperature === "hot" && <Badge text="Toả nhiệt" emoji="🔥" />}
          {eff.temperature === "cold" && <Badge text="Thu nhiệt" emoji="❄️" />}
          {eff.colorChange && <Badge text="Đổi màu" emoji="🎨" />}
          {eff.glow && <Badge text="Phát sáng" emoji="✨" />}
          <button
            onClick={() => speak(`${reaction.observation} ${reaction.explanation}`)}
            className="inline-flex items-center gap-1 rounded-full bg-primary/15 hover:bg-primary/25 border border-primary/30 px-2 py-0.5 text-[10px] font-bold text-primary transition-colors"
            title="Đọc lại bằng giọng tiếng Việt"
          >
            <Mic className="h-3 w-3" /> Đọc lại
          </button>
          <span className={`ml-auto text-[10px] font-bold uppercase tracking-wider ${il.cls}`}>
            {il.text}
          </span>
        </div>
      </div>
    </div>
  );
}

function Badge({ text, emoji }: { text: string; emoji: string }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-background/40 border border-white/10 px-2 py-0.5 text-[10px] font-bold text-foreground">
      <span>{emoji}</span> {text}
    </span>
  );
}

// ── Challenges list + tube readout ──────────────────────────────────────────

function ChallengeList({
  completed,
  activeId,
  onPick,
}: {
  completed: string[];
  activeId: string | null;
  onPick: (id: string) => void;
}) {
  return (
    <>
      {LAB_CHALLENGES.map((c) => {
        const done = completed.includes(c.id);
        const active = activeId === c.id;
        return (
          <button
            key={c.id}
            onClick={() => onPick(c.id)}
            className={`w-full text-left rounded-xl border p-3 transition-all ${
              active
                ? "border-primary bg-primary/15 shadow-glow"
                : done
                  ? "border-emerald-400/30 bg-emerald-500/10"
                  : "border-white/10 bg-background/40 hover:border-primary/40"
            }`}
          >
            <div className="flex items-center gap-2">
              <span className="text-lg shrink-0">{c.icon}</span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5">
                  <span className="text-xs font-bold truncate">{c.title}</span>
                  {done && <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />}
                </span>
                <span className="block text-[10px] text-muted-foreground">
                  {CHALLENGE_CATEGORY_LABEL[c.category]}
                  {c.requiresHeat ? " · cần đun" : ""}
                </span>
              </span>
            </div>
            {active && (
              <div className="text-[11px] text-muted-foreground mt-2 leading-snug border-t border-white/10 pt-2">
                {c.goal}
                <span className="block text-primary mt-1">💡 {c.hint}</span>
              </div>
            )}
          </button>
        );
      })}
    </>
  );
}

function TubeReadout({
  tube,
  heated,
  lastReaction,
}: {
  tube: TubeView;
  heated: boolean;
  lastReaction: LabReaction | null;
}) {
  const ph = approxPH(tube.contents);
  // Nhiệt độ định tính: nếu phản ứng gần nhất toả/thu nhiệt và xảy ra ở ống này.
  const temp = lastReaction?.effect.temperature ?? null;
  const phColor =
    ph === null
      ? "text-muted-foreground"
      : ph < 6
        ? "text-rose-400"
        : ph > 8
          ? "text-blue-400"
          : "text-emerald-400";
  const phLabel = ph === null ? "—" : ph < 6 ? "Axit" : ph > 8 ? "Bazơ" : "Trung tính";

  return (
    <div className="absolute bottom-28 left-1/2 -translate-x-1/2 z-10 pointer-events-none">
      <div className="flex items-center gap-3 rounded-full bg-card/80 backdrop-blur-xl border border-white/10 px-4 py-2 shadow-xl text-xs">
        <span className="font-bold text-muted-foreground">Ống {tube.index + 1}</span>
        <span className="flex items-center gap-1.5">
          <Droplets className="h-3.5 w-3.5 text-primary" />
          <span className="text-muted-foreground">pH</span>
          <span className={`font-mono font-bold ${phColor}`}>{ph === null ? "—" : ph}</span>
          <span className={phColor}>{phLabel}</span>
        </span>
        <span className="flex items-center gap-1.5">
          <Thermometer className="h-3.5 w-3.5 text-orange-400" />
          <span className="font-medium">
            {heated
              ? "Đang đun 🔥"
              : temp === "hot"
                ? "Toả nhiệt"
                : temp === "cold"
                  ? "Thu nhiệt"
                  : "Thường"}
          </span>
        </span>
      </div>
    </div>
  );
}

// ── Tutorial ────────────────────────────────────────────────────────────────

const TUTORIAL_STEPS = [
  {
    icon: MousePointerClick,
    title: "1 · Chọn hoá chất",
    text: "Ở kệ bên trái, bấm vào một hoá chất (vd HCl, CuSO₄). Chất đang cầm hiện ở góc trên.",
  },
  {
    icon: Beaker,
    title: "2 · Rót vào ống nghiệm",
    text: "Bấm vào một ống nghiệm 3D để rót. Nhãn nổi phía trên ống cho biết ống đang chứa chất gì.",
  },
  {
    icon: Sparkles,
    title: "3 · Quan sát phản ứng",
    text: "Khi hai chất phản ứng, bạn sẽ thấy đổi màu, sủi bọt, kết tủa hoặc khói. Bảng bên phải giải thích hiện tượng.",
  },
  {
    icon: Tornado,
    title: "4 · Khuấy & kích phản ứng",
    text: "Click phải vào ống (hoặc bấm phím S sau khi chọn) để khuấy — phản ứng nhanh hơn, tan đều hơn.",
  },
  {
    icon: Flame,
    title: "5 · Đun nóng",
    text: "Bấm nút 'Đun' dưới ống để bật đèn cồn. Phân huỷ H₂O₂ cần đun. Đốt muối kim loại còn cho ngọn lửa đổi màu (Na vàng, Cu xanh).",
  },
  {
    icon: Hand,
    title: "6 · Xoay & phóng to",
    text: "Kéo chuột để xoay góc nhìn quanh bàn, lăn chuột để phóng to. Bấm phím ? bất cứ lúc nào để xem phím tắt.",
  },
];

function TutorialOverlay({ onClose }: { onClose: () => void }) {
  const [step, setStep] = useState(0);
  const current = TUTORIAL_STEPS[step];
  const Icon = current.icon;
  const isLast = step === TUTORIAL_STEPS.length - 1;

  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="w-full max-w-md rounded-3xl bg-card border border-white/10 shadow-2xl overflow-hidden animate-in fade-in zoom-in-95">
        <div className="bg-gradient-primary px-6 py-5 flex items-center gap-3">
          <div className="h-12 w-12 rounded-2xl bg-white/20 grid place-items-center text-white shrink-0">
            <Icon className="h-6 w-6" />
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-widest text-white/80 font-bold">
              Hướng dẫn sử dụng
            </div>
            <div className="text-lg font-display font-bold text-white">{current.title}</div>
          </div>
        </div>

        <div className="p-6">
          <p className="text-sm text-muted-foreground leading-relaxed min-h-[60px]">
            {current.text}
          </p>

          {/* dots */}
          <div className="flex items-center justify-center gap-1.5 mt-4">
            {TUTORIAL_STEPS.map((_, i) => (
              <button
                key={i}
                onClick={() => setStep(i)}
                className={`h-1.5 rounded-full transition-all ${
                  i === step ? "w-6 bg-primary" : "w-1.5 bg-muted-foreground/30"
                }`}
              />
            ))}
          </div>

          <div className="flex items-center justify-between mt-6 gap-3">
            <button
              onClick={onClose}
              className="text-xs text-muted-foreground hover:text-foreground transition-colors"
            >
              Bỏ qua
            </button>
            <div className="flex items-center gap-2">
              {step > 0 && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="rounded-full"
                  onClick={() => setStep((s) => s - 1)}
                >
                  Trước
                </Button>
              )}
              {isLast ? (
                <Button size="sm" className="rounded-full bg-gradient-primary" onClick={onClose}>
                  Bắt đầu thí nghiệm
                </Button>
              ) : (
                <Button
                  size="sm"
                  className="rounded-full bg-gradient-primary"
                  onClick={() => setStep((s) => s + 1)}
                >
                  Tiếp →
                </Button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Keyboard shortcuts overlay ──────────────────────────────────────────────

function ShortcutsOverlay({ onClose }: { onClose: () => void }) {
  const items: Array<{ keys: string[]; label: string; hint?: string }> = [
    { keys: ["Click trái"], label: "Chọn / rót vào ống nghiệm" },
    { keys: ["Click phải"], label: "Khuấy ống đang trỏ tới" },
    { keys: ["Kéo chuột"], label: "Xoay góc nhìn quanh bàn" },
    { keys: ["Cuộn"], label: "Phóng to / thu nhỏ" },
    { keys: ["S"], label: "Khuấy ống đang chọn", hint: "Cần chọn ống trước" },
    { keys: ["H"], label: "Bật/tắt đèn cồn cho ống đang chọn" },
    { keys: ["R"], label: "Đổ bỏ nội dung ống đang chọn" },
    { keys: ["P"], label: "Đổi chế độ rót / pipette" },
    { keys: ["T"], label: "Chuyển dung dịch từ ống đang chọn", hint: "Click ống đích để hoàn tất" },
    { keys: ["Esc"], label: "Bỏ chọn / đóng overlay" },
    { keys: ["?"], label: "Mở/đóng bảng phím tắt này" },
  ];

  return (
    <div
      className="absolute inset-0 z-40 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-3xl bg-card border border-white/10 shadow-2xl overflow-hidden animate-in fade-in zoom-in-95"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-gradient-primary px-6 py-4 flex items-center gap-3">
          <div className="h-10 w-10 rounded-2xl bg-white/20 grid place-items-center text-white shrink-0">
            <Keyboard className="h-5 w-5" />
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-widest text-white/80 font-bold">
              Tham khảo nhanh
            </div>
            <div className="text-lg font-display font-bold text-white">Phím tắt & thao tác</div>
          </div>
        </div>
        <div className="p-5 space-y-2.5">
          {items.map((it, i) => (
            <div key={i} className="flex items-center gap-3 text-sm">
              <div className="flex items-center gap-1.5 shrink-0">
                {it.keys.map((k, j) => (
                  <kbd
                    key={j}
                    className="rounded-lg border border-white/15 bg-background/60 px-2 py-1 text-[11px] font-mono font-bold shadow-soft min-w-[34px] text-center"
                  >
                    {k}
                  </kbd>
                ))}
              </div>
              <div className="flex-1">
                <div className="text-foreground">{it.label}</div>
                {it.hint && <div className="text-[11px] text-muted-foreground">{it.hint}</div>}
              </div>
            </div>
          ))}
        </div>
        <div className="px-5 pb-5 flex justify-end">
          <Button onClick={onClose} size="sm" className="rounded-full bg-gradient-primary">
            Đã hiểu
          </Button>
        </div>
      </div>
    </div>
  );
}
