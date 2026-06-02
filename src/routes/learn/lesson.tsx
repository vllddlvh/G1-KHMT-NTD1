import { createFileRoute, Link } from "@tanstack/react-router";
import { z } from "zod";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getLessonById, getLessonsByRoad, type Lesson, type Mission } from "@/lib/lessons-data";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import {
  ChevronLeft,
  ChevronRight,
  BookOpen,
  Box,
  FlaskConical,
  X,
  Play,
  Sparkles,
  CheckCircle2,
  Circle,
} from "lucide-react";
import AtomViewer3D from "@/components/AtomViewer3D";
import { FALLBACK_ELEMENTS } from "@/lib/lesson-element-map";
import { getChallengeForLesson } from "@/lib/lab-challenges";
import { useContentStore } from "@/hooks/use-content-store";
import { appStore } from "@/store/app-store";
import TutorChat from "@/components/TutorChat";
import { stripHtml, type TutorLessonContext } from "@/lib/tutor";
import {
  missionMatchesCompare,
  missionMatchesQuiz,
  missionMatchesTool,
  missionMatchesView,
  parseCompletionKey,
} from "@/lib/lesson-missions";
import { toast } from "sonner";

const searchSchema = z.object({ lessonId: z.string().catch("road1-lesson1") });

export const Route = createFileRoute("/learn/lesson")({
  validateSearch: searchSchema,
  head: () => {
    return { meta: [{ title: "Bài học — ChemisARtry" }] };
  },
  component: LessonPage,
});

function LessonPage() {
  const { lessonId } = Route.useSearch();
  const lesson = getLessonById(lessonId);
  const { markLessonOpened, markLessonCompleted, completeMission, state } = useContentStore();

  const lessonIdSafe = lesson?.id ?? "";
  const doneMissionIds = useMemo(
    () => new Set(state.lessons[lessonIdSafe]?.missions ?? []),
    [state.lessons, lessonIdSafe],
  );

  // Helper: complete mission idempotently.
  const completeIfNew = useCallback(
    (m: Mission) => {
      if (!lesson || doneMissionIds.has(m.id)) return;
      completeMission(lesson.id, m.id);
      toast(`🎯 Hoàn thành: ${m.description}`);
    },
    [completeMission, doneMissionIds, lesson],
  );

  // Mở bài → đánh dấu in-progress (ghi nhận hoạt động cho streak).
  useEffect(() => {
    if (lesson) markLessonOpened(lesson.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lesson?.id]);

  // Hoàn thành tất cả nhiệm vụ → đánh dấu bài hoàn thành.
  useEffect(() => {
    if (!lesson) return;
    const totalMissions = lesson.practice.missions.length;
    if (totalMissions === 0) return;
    const done = state.lessons[lesson.id]?.missions.length ?? 0;
    const already = state.lessons[lesson.id]?.status === "completed";
    if (done >= totalMissions && !already) {
      markLessonCompleted(lesson.id);
      toast.success("🎉 Bạn vừa hoàn thành bài học!", { description: lesson.title });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lesson?.id, state.lessons]);

  if (!lesson) {
    return (
      <div className="min-h-screen flex items-center justify-center dark bg-background text-foreground">
        <div className="text-center">
          <div className="text-4xl mb-4">🔍</div>
          <h1 className="text-xl font-bold">Không tìm thấy bài học</h1>
          <Button asChild className="mt-4 rounded-full" variant="outline">
            <Link to="/learn">← Quay lại lộ trình</Link>
          </Button>
        </div>
      </div>
    );
  }

  const prevLesson = getLessonById(`road${lesson.roadId}-lesson${lesson.order - 1}`);
  const nextLesson = getLessonById(`road${lesson.roadId}-lesson${lesson.order + 1}`);
  const totalInRoad = getLessonsByRoad(lesson.roadId).length;

  const totalMissions = lesson.practice.missions.length;
  const completedMissions = lesson.practice.missions.filter((m) => doneMissionIds.has(m.id)).length;
  const missionPercent =
    totalMissions === 0 ? 0 : Math.round((completedMissions / totalMissions) * 100);

  // Ngữ cảnh truyền cho Trợ giảng để câu trả lời bám sát bài học.
  const tutorContext: TutorLessonContext = {
    lessonId: lesson.id,
    title: lesson.title,
    chapter: lesson.chapter,
    roadId: lesson.roadId,
    theory: lesson.theory ? stripHtml(lesson.theory) : undefined,
  };
  const tutorSuggestions = [
    `Giải thích ngắn gọn nội dung chính của bài "${lesson.title}".`,
    "Cho mình một ví dụ minh hoạ dễ hiểu.",
    "Ra cho mình một câu hỏi để tự kiểm tra.",
  ];

  return (
    <div className="dark h-screen bg-background text-foreground fixed inset-0 z-50 flex flex-col font-body overflow-hidden">
      {/* Background noise */}
      <div className="absolute inset-0 bg-[url('https://grainy-gradients.vercel.app/noise.svg')] opacity-[0.03] mix-blend-overlay pointer-events-none z-0" />

      {/* Header */}
      <div className="shrink-0 px-4 md:px-6 py-4 flex items-center justify-between pointer-events-none relative z-20">
        <div className="pointer-events-auto">
          <div className="bg-card/40 border border-border/50 backdrop-blur-xl px-4 py-2 rounded-full flex items-center gap-2 text-sm font-bold shadow-soft">
            Bài {lesson.order} <span className="text-muted-foreground">/ {totalInRoad}</span>
          </div>
        </div>

        <div className="pointer-events-auto flex-1 flex justify-center px-4 min-w-0">
          <div className="flex flex-col items-center text-center min-w-0">
            <h1 className="text-xl md:text-3xl font-display font-bold text-foreground drop-shadow-md truncate max-w-full">
              Bài {lesson.order}: {lesson.title}
            </h1>
            <div className="text-[11px] font-bold uppercase tracking-widest text-primary drop-shadow-sm mt-1 truncate max-w-full">
              {lesson.chapter}
            </div>
          </div>
        </div>

        <div className="pointer-events-auto flex items-center gap-2">
          <TutorChat
            lesson={tutorContext}
            suggestions={tutorSuggestions}
            trigger={
              <button
                className="h-12 flex items-center gap-1.5 rounded-full bg-gradient-primary text-primary-foreground px-4 font-bold shadow-glow transition-transform hover:scale-105 cursor-pointer"
                aria-label="Hỏi Trợ giảng Hoá học"
              >
                <Sparkles className="size-4" />
                <span className="hidden md:inline text-sm">Trợ giảng</span>
              </button>
            }
          />
          <Link
            to="/learn/road"
            search={{ roadId: lesson.roadId }}
            className="size-12 rounded-full bg-card/40 border border-border/50 grid place-items-center text-muted-foreground hover:text-foreground hover:bg-card/80 transition-all cursor-pointer pointer-events-auto shadow-soft backdrop-blur-xl"
            aria-label="Đóng bài học"
          >
            <X className="size-6" />
          </Link>
        </div>
      </div>

      {/* Mission progress strip */}
      {totalMissions > 0 && (
        <div className="shrink-0 mx-auto max-w-5xl w-full px-4 md:px-6 -mt-1 mb-3 relative z-10">
          <div className="rounded-full border border-border/50 bg-card/40 backdrop-blur-xl px-4 py-2 flex items-center gap-3 shadow-soft">
            <span className="text-xs font-bold text-muted-foreground shrink-0">
              Nhiệm vụ {completedMissions}/{totalMissions}
            </span>
            <div className="flex-1 h-2 rounded-full bg-muted/60 overflow-hidden">
              <div
                className="h-full bg-gradient-primary transition-all duration-500"
                style={{ width: `${missionPercent}%` }}
              />
            </div>
            <span className="text-xs font-bold text-primary shrink-0 tabular-nums">
              {missionPercent}%
            </span>
          </div>
        </div>
      )}

      {/* Content Container */}
      <div className="mx-auto max-w-5xl px-4 md:px-6 relative z-10 flex-1 w-full flex flex-col min-h-0 pb-6">
        <Tabs defaultValue="theory" className="flex-1 flex flex-col min-h-0">
          <TabsList className="grid h-auto grid-cols-3 mb-2 bg-card/40 border border-border/50 backdrop-blur-xl rounded-2xl shadow-soft shrink-0 relative z-20">
            <TabsTrigger
              value="theory"
              className="gap-2 rounded-xl data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-glow transition-all py-2.5"
            >
              <BookOpen className="size-4" /> <span className="font-bold">Lý thuyết</span>
            </TabsTrigger>
            <TabsTrigger
              value="explore"
              className="gap-2 rounded-xl data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-glow transition-all py-2.5"
            >
              <Box className="size-4" />{" "}
              <span className="font-bold hidden sm:inline">Khám phá 3D</span>
              <span className="font-bold sm:hidden">3D</span>
            </TabsTrigger>
            <TabsTrigger
              value="practice"
              className="gap-2 rounded-xl data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-glow transition-all py-2.5"
            >
              <FlaskConical className="size-4" />{" "}
              <span className="font-bold hidden sm:inline">Thực hành</span>
              <span className="font-bold sm:hidden">Lab</span>
            </TabsTrigger>
          </TabsList>

          {/* Tabs Content */}
          <div className="flex-1 min-h-0 relative mb-6">
            {/* Tab 1: Lý thuyết */}
            <TabsContent value="theory" className="absolute inset-0 m-0 outline-none">
              <div className="bg-card/40 border border-border/50 backdrop-blur-xl rounded-3xl p-6 md:p-8 shadow-soft h-full overflow-y-auto [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
                <TheoryTab lesson={lesson} completeIfNew={completeIfNew} />
              </div>
            </TabsContent>

            {/* Tab 2: Khám phá 3D */}
            <TabsContent value="explore" className="absolute inset-0 m-0 outline-none">
              <div className="bg-card/40 border border-border/50 backdrop-blur-xl rounded-3xl p-5 md:p-6 shadow-soft h-full flex flex-col">
                <ExploreTab lesson={lesson} completeIfNew={completeIfNew} />
              </div>
            </TabsContent>

            {/* Tab 3: Thực hành */}
            <TabsContent value="practice" className="absolute inset-0 m-0 outline-none">
              <div className="bg-card/40 border border-border/50 backdrop-blur-xl rounded-3xl p-6 md:p-8 shadow-soft h-full overflow-y-auto [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
                <PracticeTab
                  lesson={lesson}
                  doneMissionIds={doneMissionIds}
                  completeIfNew={completeIfNew}
                />
              </div>
            </TabsContent>
          </div>

          {/* Bottom nav */}
          <div className="shrink-0 flex items-center justify-between gap-4 relative z-20">
            {prevLesson ? (
              <Button
                asChild
                variant="outline"
                className="rounded-full h-11 px-5 bg-card/60 backdrop-blur-xl border-border/50 shadow-soft hover:bg-card/80 text-foreground font-bold transition-all text-sm"
              >
                <Link to="/learn/lesson" search={{ lessonId: prevLesson.id }}>
                  <ChevronLeft className="size-4 mr-1.5" />{" "}
                  <span className="hidden sm:inline">Bài trước</span>
                  <span className="sm:hidden">Trước</span>
                </Link>
              </Button>
            ) : (
              <div />
            )}
            {nextLesson ? (
              <Button
                asChild
                className="rounded-full h-11 px-6 bg-gradient-primary shadow-glow hover:shadow-glow-lg text-primary-foreground font-bold transition-all border-0 text-sm"
              >
                <Link to="/learn/lesson" search={{ lessonId: nextLesson.id }}>
                  <span className="hidden sm:inline">Bài tiếp theo</span>
                  <span className="sm:hidden">Tiếp</span> <ChevronRight className="size-4 ml-1.5" />
                </Link>
              </Button>
            ) : (
              <Button
                asChild
                className="rounded-full h-11 px-6 bg-gradient-primary shadow-glow hover:shadow-glow-lg text-primary-foreground font-bold transition-all border-0 text-sm"
              >
                <Link to="/learn/road" search={{ roadId: lesson.roadId }}>
                  Hoàn thành 🎉
                </Link>
              </Button>
            )}
          </div>
        </Tabs>
      </div>
    </div>
  );
}

// ── Theory Tab ────────────────────────────────────────────────────────────
function TheoryTab({
  lesson,
  completeIfNew,
}: {
  lesson: Lesson;
  completeIfNew: (m: Mission) => void;
}) {
  const [quizAnswers, setQuizAnswers] = useState<Record<string, number>>({});

  // Quiz hoàn thành đầy đủ → mark mission "quiz".
  useEffect(() => {
    if (lesson.quiz.length === 0) return;
    const correctCount = lesson.quiz.filter((q) => quizAnswers[q.id] === q.answer).length;
    for (const m of lesson.practice.missions) {
      if (missionMatchesQuiz(m, correctCount, lesson.quiz.length)) {
        completeIfNew(m);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quizAnswers, lesson.id]);

  const correctCount = lesson.quiz.filter((q) => quizAnswers[q.id] === q.answer).length;
  const answeredCount = Object.keys(quizAnswers).length;

  return (
    <div className="space-y-8 max-w-3xl mx-auto pb-4">
      {lesson.theory ? (
        <div
          className="prose dark:prose-invert prose-headings:font-display prose-headings:font-bold prose-a:text-primary prose-a:no-underline hover:prose-a:underline max-w-none"
          dangerouslySetInnerHTML={{ __html: lesson.theory }}
        />
      ) : (
        <div className="rounded-3xl border border-dashed border-border/50 bg-muted/20 p-12 text-center text-muted-foreground">
          <div className="text-4xl mb-4 drop-shadow-sm">📝</div>
          <p className="font-bold text-lg text-foreground">
            Nội dung lý thuyết đang được biên soạn.
          </p>
          <p className="text-sm mt-2">
            Chuyển sang tab <strong>Khám phá 3D</strong> hoặc <strong>Thực hành</strong> để học
            ngay.
          </p>
        </div>
      )}

      {/* Inline Quiz */}
      {lesson.quiz.length > 0 && (
        <div className="rounded-3xl border border-border/50 bg-card/60 p-6 shadow-sm mt-8">
          <div className="flex items-center justify-between mb-6 gap-3 flex-wrap">
            <h3 className="font-bold text-xl flex items-center gap-2">
              <span className="text-primary">✨</span> Quiz nhanh
            </h3>
            {answeredCount > 0 && (
              <span className="text-xs font-bold text-muted-foreground">
                Đã trả lời {answeredCount}/{lesson.quiz.length} · Đúng {correctCount}
              </span>
            )}
          </div>
          <div className="space-y-8">
            {lesson.quiz.map((q) => (
              <div key={q.id}>
                <p className="font-bold text-base mb-4">{q.question}</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {q.options.map((opt, i) => {
                    const chosen = quizAnswers[q.id];
                    const isChosen = chosen === i;
                    const isCorrect = i === q.answer;
                    const showResult = chosen !== undefined;
                    return (
                      <button
                        key={i}
                        disabled={showResult}
                        onClick={() => setQuizAnswers((prev) => ({ ...prev, [q.id]: i }))}
                        className={`rounded-2xl border p-4 text-sm font-bold text-left transition-all ${
                          showResult
                            ? isCorrect
                              ? "border-green-500 bg-green-500/10 text-green-400 shadow-[0_0_15px_rgba(34,197,94,0.1)]"
                              : isChosen
                                ? "border-red-400 bg-red-400/10 text-red-400 shadow-[0_0_15px_rgba(248,113,113,0.1)]"
                                : "border-border/50 opacity-50 bg-card/40"
                            : "border-border/50 bg-card/40 hover:border-primary/50 hover:bg-card/60"
                        }`}
                      >
                        {opt}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
          {answeredCount === lesson.quiz.length && correctCount === lesson.quiz.length && (
            <div className="mt-6 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 p-4 text-sm text-emerald-400 font-bold flex items-center gap-2">
              ✅ Tuyệt vời — bạn đã trả lời đúng hết!
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ── Explore 3D Tab ────────────────────────────────────────────────────────
function ExploreTab({
  lesson,
  completeIfNew,
}: {
  lesson: Lesson;
  completeIfNew: (m: Mission) => void;
}) {
  const elements = lesson.explore3D.elements;
  const [selected, setSelected] = useState(elements[0] ?? "");
  // Tập symbol đã xem trong session — phục vụ "compare:Li,Na,K".
  const viewedRef = useRef<Set<string>>(new Set());

  const elData = selected ? FALLBACK_ELEMENTS[selected] : null;

  // Khi đổi nguyên tố đang xem → kiểm tra mission "view:" và "compare:".
  useEffect(() => {
    if (!selected) return;
    viewedRef.current.add(selected);
    for (const m of lesson.practice.missions) {
      if (missionMatchesView(m, selected) || missionMatchesCompare(m, viewedRef.current)) {
        completeIfNew(m);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, lesson.id]);

  return (
    <div className="flex flex-col md:flex-row gap-5 h-full flex-1 min-h-0">
      {elements.length > 0 ? (
        <>
          {/* Left Panel: Info & Selection */}
          <div className="w-full md:w-[280px] lg:w-[320px] flex flex-col gap-4 overflow-y-auto pr-2 shrink-0 [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
            <div className="space-y-2">
              <div className="text-[11px] font-bold uppercase tracking-widest text-primary">
                Nguyên tố
              </div>
              <div className="flex flex-wrap gap-1.5">
                {elements.map((el) => (
                  <button
                    key={el}
                    onClick={() => setSelected(el)}
                    className={`h-9 px-3 rounded-lg text-sm font-bold border transition-all ${
                      selected === el
                        ? "bg-primary text-primary-foreground border-primary shadow-glow"
                        : "bg-card/40 border-border/50 hover:border-primary/40 text-foreground hover:bg-card/60"
                    }`}
                  >
                    {el}
                  </button>
                ))}
              </div>
            </div>

            {elData && (
              <div className="rounded-2xl bg-card/40 border border-border/50 p-4 shadow-sm flex flex-col gap-4">
                <div className="flex items-center gap-3">
                  <div className="size-12 rounded-xl bg-primary/20 text-primary font-display font-bold text-2xl flex items-center justify-center shrink-0">
                    {elData.symbol}
                  </div>
                  <div>
                    <div className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">
                      Nguyên tử khối
                    </div>
                    <div className="text-lg font-bold">{elData.atomic_mass}</div>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div className="text-center bg-card/60 rounded-xl p-2 border border-border/50">
                    <div className="text-[10px] text-muted-foreground font-bold uppercase">
                      Proton
                    </div>
                    <div className="font-mono font-bold text-base">{elData.number}</div>
                  </div>
                  <div className="text-center bg-card/60 rounded-xl p-2 border border-border/50">
                    <div className="text-[10px] text-muted-foreground font-bold uppercase">
                      Neutron
                    </div>
                    <div className="font-mono font-bold text-base">
                      {Math.round(elData.atomic_mass) - elData.number}
                    </div>
                  </div>
                  <div className="text-center bg-card/60 rounded-xl p-2 border border-border/50">
                    <div className="text-[10px] text-muted-foreground font-bold uppercase">
                      Electron
                    </div>
                    <div className="font-mono font-bold text-base">{elData.number}</div>
                  </div>
                </div>
                <div className="bg-card/60 rounded-xl p-3 border border-border/50">
                  <div className="text-[10px] text-muted-foreground font-bold uppercase mb-1">
                    Cấu hình Electron
                  </div>
                  <div className="font-mono font-bold text-sm text-primary">
                    {elData.shells.join(", ")}
                  </div>
                </div>
              </div>
            )}

            {lesson.explore3D.molecules.length > 0 && (
              <div className="space-y-2 mt-auto pt-4 border-t border-border/50">
                <div className="text-[11px] font-bold uppercase tracking-widest text-primary">
                  Phân tử liên quan
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {lesson.explore3D.molecules.map((f) => (
                    <Link
                      key={f}
                      to="/tools/molecules"
                      className="px-3 py-1.5 rounded-lg bg-card/60 border border-border/50 text-sm font-mono font-bold hover:bg-primary/20 hover:border-primary/40 hover:text-primary transition-all text-foreground"
                    >
                      {f}
                    </Link>
                  ))}
                </div>
              </div>
            )}

            <Button
              asChild
              variant="outline"
              className="rounded-xl w-full border-border/50 bg-card/60 font-bold h-10 shadow-sm hover:bg-card/80 mt-2 shrink-0"
            >
              <Link
                to="/tools/periodic-table"
                onClick={() => {
                  // Mở tools → mark mission tools:periodic-table nếu có.
                  for (const m of lesson.practice.missions) {
                    if (missionMatchesTool(m, "periodic-table")) completeIfNew(m);
                  }
                }}
              >
                Bảng tuần hoàn ↗
              </Link>
            </Button>
          </div>

          {/* Right Panel: 3D Viewer */}
          <div className="w-full md:w-auto flex-1 min-h-[300px] md:min-h-0 h-full relative rounded-2xl overflow-hidden bg-gradient-to-br from-slate-950 via-slate-900 to-teal-950 shadow-inner border border-border/20">
            {elData ? (
              <>
                <AtomViewer3D
                  shells={elData.shells}
                  protons={elData.number}
                  neutrons={Math.round(elData.atomic_mass) - elData.number}
                  symbol={elData.symbol}
                  height="100%"
                  autoRotate
                  interactive
                  showShellLabels
                />
                <div className="absolute bottom-3 left-0 right-0 text-center pointer-events-none opacity-50 text-[11px] font-medium uppercase tracking-widest text-white/70">
                  Kéo thả để xoay · Cuộn để thu phóng
                </div>
              </>
            ) : (
              <div className="w-full h-full flex items-center justify-center text-muted-foreground font-bold bg-card/20 backdrop-blur-xl">
                Chọn nguyên tố để xem mô hình 3D
              </div>
            )}
          </div>
        </>
      ) : (
        <EmptyExploreState lesson={lesson} completeIfNew={completeIfNew} />
      )}
    </div>
  );
}

function EmptyExploreState({
  lesson,
  completeIfNew,
}: {
  lesson: Lesson;
  completeIfNew: (m: Mission) => void;
}) {
  const onMolecule = useCallback(
    (formula: string) => {
      for (const m of lesson.practice.missions) {
        if (missionMatchesView(m, formula)) completeIfNew(m);
      }
    },
    [lesson, completeIfNew],
  );
  return (
    <div className="flex-1 flex flex-col items-center justify-center text-center gap-4 p-8">
      <div className="text-5xl">🧬</div>
      <div>
        <div className="font-bold text-lg">Bài này tập trung vào phân tử</div>
        <div className="text-sm text-muted-foreground mt-1">
          Mở các phân tử liên quan dưới đây hoặc chuyển sang tab Thực hành.
        </div>
      </div>
      <div className="flex flex-wrap gap-2 justify-center">
        {lesson.explore3D.molecules.map((f) => (
          <Link
            key={f}
            to="/tools/molecules"
            onClick={() => onMolecule(f)}
            className="px-3 py-1.5 rounded-lg bg-card/60 border border-border/50 text-sm font-mono font-bold hover:bg-primary/20 hover:border-primary/40 hover:text-primary transition-all"
          >
            {f}
          </Link>
        ))}
      </div>
    </div>
  );
}

// ── Practice Tab ──────────────────────────────────────────────────────────
function PracticeTab({
  lesson,
  doneMissionIds,
  completeIfNew,
}: {
  lesson: Lesson;
  doneMissionIds: Set<string>;
  completeIfNew: (m: Mission) => void;
}) {
  const wetChallenge = getChallengeForLesson(lesson.id);
  const totalMissions = lesson.practice.missions.length;
  const completedMissions = lesson.practice.missions.filter((m) => doneMissionIds.has(m.id)).length;
  return (
    <div className="space-y-6 max-w-3xl mx-auto pb-4">
      {totalMissions > 0 && (
        <MissionChecklist
          lesson={lesson}
          doneMissionIds={doneMissionIds}
          completeIfNew={completeIfNew}
          completed={completedMissions}
          total={totalMissions}
        />
      )}

      <div>
        <h3 className="font-bold text-lg mb-4 flex items-center gap-2">
          <span className="text-primary text-xl">⚡</span> Chọn chế độ thực hành
        </h3>
        <div className="grid sm:grid-cols-2 gap-4">
          <PracticeCard
            icon="🖥️"
            title="Mô phỏng 3D"
            subtitle="Kéo thả tương tác · Không cần camera"
            lessonId={lesson.id}
            mode="sim"
            recommended={lesson.practice.recommendedMode === "sim"}
          />
          <PracticeCard
            icon="📷"
            title="AR Lab (Camera)"
            subtitle="Dùng thẻ AR để điều khiển · Yêu cầu camera"
            lessonId={lesson.id}
            mode="ar"
            recommended={lesson.practice.recommendedMode === "ar"}
            highlight={lesson.practice.recommendedMode !== "sim"}
          />
        </div>

        {/* Lab ướt — gợi ý thử thách phù hợp với bài học (nếu có) */}
        {wetChallenge && (
          <Link
            to="/lab/wet"
            search={{ lesson: lesson.id, challenge: wetChallenge.id }}
            className="group mt-4 flex items-center gap-4 rounded-3xl border border-amber-500/40 bg-amber-500/5 p-5 transition-all hover:bg-amber-500/10 hover:shadow-[0_0_30px_rgba(245,158,11,0.12)]"
          >
            <div className="size-14 rounded-2xl bg-card/80 border border-border/50 shadow-sm flex items-center justify-center text-3xl group-hover:scale-110 transition-transform">
              🧪
            </div>
            <div className="min-w-0 flex-1">
              <div className="font-bold text-lg text-foreground">Phòng thí nghiệm ướt 3D</div>
              <div className="text-sm font-medium text-muted-foreground mt-0.5">
                Thử thách: {wetChallenge.title} — {wetChallenge.hint}
              </div>
            </div>
            <span className="text-sm font-bold text-amber-500 bg-amber-500/10 px-3 py-1.5 rounded-full group-hover:bg-amber-500 group-hover:text-white transition-colors shrink-0">
              Vào lab →
            </span>
          </Link>
        )}
      </div>
    </div>
  );
}

function MissionChecklist({
  lesson,
  doneMissionIds,
  completeIfNew,
  completed,
  total,
}: {
  lesson: Lesson;
  doneMissionIds: Set<string>;
  completeIfNew: (m: Mission) => void;
  completed: number;
  total: number;
}) {
  const allDone = completed === total;
  return (
    <div className="rounded-3xl border border-border/50 bg-card/60 p-6 shadow-sm">
      <div className="flex items-center justify-between mb-4 gap-3">
        <h3 className="font-bold text-lg flex items-center gap-2">
          <span className="text-primary text-xl">🎯</span> Nhiệm vụ bài học
        </h3>
        <span
          className={`text-xs font-bold px-2.5 py-1 rounded-full border ${
            allDone
              ? "text-emerald-400 bg-emerald-500/10 border-emerald-500/30"
              : "text-muted-foreground bg-muted/50 border-border"
          }`}
        >
          {completed}/{total}
        </span>
      </div>
      <ul className="space-y-2">
        {lesson.practice.missions.map((m) => (
          <MissionItem
            key={m.id}
            mission={m}
            done={doneMissionIds.has(m.id)}
            completeIfNew={completeIfNew}
          />
        ))}
      </ul>
      {allDone && total > 0 && (
        <div className="mt-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 p-3 text-sm text-emerald-400 font-bold flex items-center gap-2">
          ✅ Hoàn thành tất cả nhiệm vụ — bài học đã được đánh dấu xong!
        </div>
      )}
    </div>
  );
}

function MissionItem({
  mission,
  done,
  completeIfNew,
}: {
  mission: Mission;
  done: boolean;
  completeIfNew: (m: Mission) => void;
}) {
  const parsed = parseCompletionKey(mission.completionKey);
  const autoTrack = parsed.kind === "react" || parsed.kind === "spawn" || parsed.kind === "balance";
  return (
    <li
      className={`flex items-start gap-3 p-3 rounded-2xl border transition-colors ${
        done ? "bg-emerald-500/5 border-emerald-500/30" : "bg-card/40 border-border/30"
      }`}
    >
      <div className="mt-0.5 shrink-0">
        {done ? (
          <CheckCircle2 className="size-5 text-emerald-500" />
        ) : (
          <Circle className="size-5 text-muted-foreground" />
        )}
      </div>
      <div className="flex-1 min-w-0">
        <div className="font-medium text-sm leading-snug">{mission.description}</div>
        <div className="mt-1 flex items-center gap-2 flex-wrap">
          <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
            {missionKindLabel(parsed.kind)}
          </span>
          {!done && !autoTrack && (
            <button
              onClick={() => completeIfNew(mission)}
              className="text-[11px] font-bold text-primary hover:text-primary/80 underline-offset-2 hover:underline"
            >
              Đánh dấu đã làm
            </button>
          )}
          {!done && autoTrack && (
            <span className="text-[10px] font-medium text-muted-foreground italic">
              Tự đánh dấu khi bạn thực hiện trong Lab
            </span>
          )}
        </div>
      </div>
    </li>
  );
}

// missionKindLabel formats the parsed kind into a human label.
function missionKindLabel(kind: ReturnType<typeof parseCompletionKey>["kind"]): string {
  switch (kind) {
    case "react":
      return "Phản ứng (Lab)";
    case "balance":
      return "Cân bằng";
    case "spawn":
      return "Tạo phân tử (Lab)";
    case "view":
      return "Xem 3D";
    case "compare":
      return "So sánh";
    case "tools":
      return "Công cụ";
    case "ar":
      return "AR Lab";
    case "sim":
      return "Mô phỏng";
    case "quiz":
      return "Quiz";
    case "manual":
    default:
      return "Tự đánh dấu";
  }
}

function PracticeCard({
  icon,
  title,
  subtitle,
  lessonId,
  mode,
  highlight,
  recommended,
}: {
  icon: string;
  title: string;
  subtitle: string;
  lessonId: string;
  mode: "sim" | "ar";
  highlight?: boolean;
  recommended?: boolean;
}) {
  const onEnter = () => appStore.enterLessonContext(lessonId);
  return (
    <Link
      to={mode === "ar" ? "/lab/ar" : "/lab/sim"}
      search={{ lesson: lessonId }}
      onClick={onEnter}
      className={`group rounded-3xl border p-6 transition-all flex flex-col gap-4 relative overflow-hidden ${
        highlight
          ? "border-primary/50 bg-primary/5 hover:bg-primary/10 hover:shadow-[0_0_30px_rgba(45,212,191,0.15)]"
          : "border-border/50 bg-card/40 hover:bg-card/60 hover:border-primary/30 shadow-soft"
      }`}
    >
      {highlight && <div className="absolute top-0 left-0 w-full h-1 bg-gradient-primary" />}
      {recommended && (
        <span className="absolute top-3 right-3 text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-primary/20 text-primary border border-primary/30">
          Đề xuất
        </span>
      )}

      <div className="size-14 rounded-2xl bg-card/80 border border-border/50 shadow-sm flex items-center justify-center text-3xl group-hover:scale-110 transition-transform">
        {icon}
      </div>
      <div>
        <div className="font-bold text-lg text-foreground">{title}</div>
        <div className="text-sm font-medium text-muted-foreground mt-1">{subtitle}</div>
      </div>

      <div className="mt-auto pt-4 flex items-center text-sm font-bold text-primary">
        <span className="bg-primary/10 px-3 py-1.5 rounded-full flex items-center gap-1.5 group-hover:bg-primary group-hover:text-primary-foreground transition-colors">
          Bắt đầu <Play className="size-3 fill-current" />
        </span>
      </div>
    </Link>
  );
}

// Re-export icons used elsewhere — not actually used externally but kept to avoid
// stripping imports the build relies on for production minification.
