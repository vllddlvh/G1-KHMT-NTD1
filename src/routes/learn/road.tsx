import { createFileRoute, Link } from "@tanstack/react-router";
import { z } from "zod";
import { getLessonsByRoad, type Lesson } from "@/lib/lessons-data";
import { Button } from "@/components/ui/button";
import { LessonStatusBadge } from "@/components/LessonStatusBadge";
import { useContentStore } from "@/hooks/use-content-store";
import { CheckCircle2, Circle, Lock, Trophy } from "lucide-react";

const searchSchema = z.object({ roadId: z.coerce.number().int().min(1).max(2).catch(1) });

export const Route = createFileRoute("/learn/road")({
  validateSearch: searchSchema,
  head: () => ({
    meta: [{ title: `Road — ChemisARtry` }],
  }),
  component: RoadPage,
});

const ROAD_META = {
  1: {
    icon: "🧪",
    title: "Road 1: Nguyên tố & Liên kết Hoá học",
    color: "text-blue-600 dark:text-blue-400",
  },
  2: {
    icon: "⚗️",
    title: "Road 2: Phản ứng Hoá học",
    color: "text-purple-600 dark:text-purple-400",
  },
} as const;

function RoadPage() {
  const { roadId } = Route.useSearch();
  const id = (roadId === 2 ? 2 : 1) as 1 | 2;
  const meta = ROAD_META[id];
  const lessons = getLessonsByRoad(id);
  const { lessonStatus, roadProgress } = useContentStore();
  const progress = roadProgress(id);

  // Group by chapter (giữ thứ tự xuất hiện đầu tiên).
  const chapters = lessons.reduce<Record<string, Lesson[]>>((acc, l) => {
    if (!acc[l.chapter]) acc[l.chapter] = [];
    acc[l.chapter].push(l);
    return acc;
  }, {});

  // Bài kế tiếp để học: ưu tiên in-progress → current → bài đầu tiên.
  // Nếu road đã 100% → null (UI ẩn CTA "tiếp tục", hiện trophy).
  const isComplete = progress.percent === 100 && progress.total > 0;
  const inProgress = lessons.find((l) => lessonStatus(l.id) === "in-progress");
  const current = lessons.find((l) => lessonStatus(l.id) === "current");
  const nextLesson = inProgress ?? current ?? null;

  return (
    <div className="dark h-full bg-background text-foreground overflow-y-auto font-body flex flex-col relative">
      <div className="absolute inset-0 bg-[url('https://grainy-gradients.vercel.app/noise.svg')] opacity-[0.03] mix-blend-overlay pointer-events-none z-0" />

      <div className="mx-auto max-w-3xl px-6 py-8 relative z-10 flex-1 w-full">
        {/* Back link */}
        <Link
          to="/learn"
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors mb-6"
        >
          ← Quay lại Lộ trình học
        </Link>

        <div className="flex items-center gap-5 mb-10">
          <span className="text-5xl drop-shadow-md">{meta.icon}</span>
          <div className="min-w-0">
            <h1 className="text-3xl font-display font-bold">{meta.title}</h1>
            <p className="text-muted-foreground mt-1 font-medium">{lessons.length} bài học</p>
          </div>
        </div>

        {/* Progress bar */}
        <div className="mb-10 p-6 rounded-3xl border border-border/50 bg-card/40 backdrop-blur-xl shadow-soft">
          <div className="flex justify-between text-sm font-bold text-muted-foreground mb-4">
            <span>Tiến độ hiện tại</span>
            <span>
              {progress.completed} / {progress.total} bài · {progress.percent}%
            </span>
          </div>
          <div className="h-3 rounded-full bg-muted/80 shadow-inner overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-primary transition-all duration-700"
              style={{ width: `${progress.percent}%` }}
            />
          </div>
          {isComplete && (
            <div className="mt-4 flex items-center gap-2 text-sm font-bold text-emerald-400">
              <Trophy className="size-4" /> Bạn đã hoàn thành Road này. Hãy thử ôn tập hoặc sang
              road kế tiếp!
            </div>
          )}
        </div>

        {/* Chapters */}
        <div className="space-y-10">
          {Object.entries(chapters).map(([chapter, chLessons]) => (
            <div key={chapter}>
              <h2 className="text-sm font-bold uppercase tracking-widest text-primary mb-4 ml-2">
                {chapter}
              </h2>
              <div className="rounded-3xl border border-border/50 bg-card/40 backdrop-blur-xl overflow-hidden divide-y divide-border/50 shadow-soft">
                {chLessons.map((lesson) => (
                  <LessonRow
                    key={lesson.id}
                    lesson={lesson}
                    status={lessonStatus(lesson.id)}
                    isNext={nextLesson?.id === lesson.id}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>

        {/* Bottom CTA */}
        <div className="mt-12 pt-8 border-t border-border/50">
          {isComplete ? (
            <div className="flex flex-col sm:flex-row items-stretch gap-3">
              <Button
                asChild
                size="lg"
                variant="outline"
                className="flex-1 rounded-full h-14 font-bold text-lg border-border/50 bg-card/60 hover:bg-card/80"
              >
                <Link to="/learn/lesson" search={{ lessonId: lessons[0].id }}>
                  Ôn tập từ đầu
                </Link>
              </Button>
              {id === 1 ? (
                <Button
                  asChild
                  size="lg"
                  className="flex-1 rounded-full bg-gradient-primary hover:shadow-glow transition-all h-14 font-bold text-primary-foreground border-0 text-lg"
                >
                  <Link to="/learn/road" search={{ roadId: 2 }}>
                    Sang Road 2 →
                  </Link>
                </Button>
              ) : (
                <Button
                  asChild
                  size="lg"
                  className="flex-1 rounded-full bg-gradient-primary hover:shadow-glow transition-all h-14 font-bold text-primary-foreground border-0 text-lg"
                >
                  <Link to="/progress">Xem thành tích 🏆</Link>
                </Button>
              )}
            </div>
          ) : nextLesson ? (
            <Button
              asChild
              size="lg"
              className="w-full rounded-full bg-gradient-primary hover:shadow-glow transition-all h-14 font-bold text-primary-foreground border-0 text-lg"
            >
              <Link to="/learn/lesson" search={{ lessonId: nextLesson.id }}>
                {progress.completed > 0
                  ? `Tiếp tục: Bài ${nextLesson.order} →`
                  : `Bắt đầu Bài ${nextLesson.order} →`}
              </Link>
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function LessonRow({
  lesson,
  status,
  isNext,
}: {
  lesson: Lesson;
  status: "locked" | "current" | "completed" | "in-progress";
  isNext: boolean;
}) {
  const locked = status === "locked";
  const completed = status === "completed";
  const active = status === "current" || status === "in-progress";
  return (
    <div
      className={`flex items-center gap-5 px-6 py-5 transition-colors ${
        locked ? "opacity-60" : "hover:bg-card/60"
      } ${isNext ? "bg-primary/5" : ""}`}
    >
      <div className="shrink-0 mt-0.5" aria-hidden="true">
        {completed && (
          <CheckCircle2 className="size-6 text-emerald-500 drop-shadow-[0_0_8px_rgba(16,185,129,0.4)]" />
        )}
        {active && (
          <Circle className="size-6 text-primary drop-shadow-[0_0_8px_rgba(45,212,191,0.5)] fill-primary/20" />
        )}
        {locked && <Lock className="size-5 text-muted-foreground" />}
      </div>
      <div className="flex-1 min-w-0">
        <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground mb-1.5">
          {lesson.chapter.split(":")[0]?.trim()}
        </div>
        <div className="font-bold text-foreground text-[16px] truncate">
          Bài {lesson.order}: {lesson.title}
        </div>
        <div className="mt-2 flex items-center gap-2 flex-wrap">
          <LessonStatusBadge status={status} />
          {isNext && !completed && (
            <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-primary/20 text-primary border border-primary/30">
              Tiếp theo
            </span>
          )}
        </div>
      </div>
      {/* Road 2 soft-lock: vẫn cho vào học. */}
      <Link
        to="/learn/lesson"
        search={{ lessonId: lesson.id }}
        className={`text-sm font-bold px-5 py-2.5 rounded-xl transition-all shrink-0 ${
          completed
            ? "text-muted-foreground bg-muted/50 hover:bg-muted"
            : "bg-primary text-primary-foreground hover:bg-primary/90 shadow-sm"
        }`}
      >
        {completed ? "Ôn tập" : active ? "Tiếp tục" : "Học ngay"}
      </Link>
    </div>
  );
}
