// /progress — Nhật ký phòng thí nghiệm (Lab Journal Dashboard)
//
// Dashboard layout: hero summary (level + XP), KPI grid, activity heatmap,
// charts (chapter completion, challenge categories, activity sparkline) and
// achievements gallery. All data is derived from the local Content_Store via
// helpers in `src/lib/lab-stats.ts` — no backend, fully reactive.

import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo } from "react";
import {
  Trophy,
  Atom,
  Flame,
  BookCheck,
  Beaker,
  Target,
  Sparkles,
  TrendingUp,
  Calendar,
  Zap,
} from "lucide-react";
import {
  ResponsiveContainer,
  RadialBarChart,
  RadialBar,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  PolarAngleAxis,
} from "recharts";
import { Button } from "@/components/ui/button";
import { useContentStore } from "@/hooks/use-content-store";
import { LAB_CHALLENGES } from "@/lib/lab-challenges";
import {
  buildSummary,
  buildActivityHeatmap,
  buildChapterStats,
  buildChallengeCategoryStats,
  buildTimeline,
  buildRecentChallenges,
} from "@/lib/lab-stats";

export const Route = createFileRoute("/progress")({
  head: () => ({
    meta: [
      { title: "Nhật ký phòng thí nghiệm — ChemisARtry" },
      {
        name: "description",
        content:
          "Dashboard tổng hợp tiến độ học, hoạt động lab, thử thách đã chinh phục và thành tích.",
      },
    ],
  }),
  component: ProgressPage,
});

function ProgressPage() {
  const { state, roadProgress, streak, achievements, lessonsCompleted } = useContentStore();
  const road1 = roadProgress(1);
  const road2 = roadProgress(2);
  const totalLessons = road1.total + road2.total;
  const unlocked = achievements.filter((a) => a.obtained);

  const summary = useMemo(() => buildSummary(state, streak), [state, streak]);
  const heatmap = useMemo(() => buildActivityHeatmap(state, 12), [state]);
  const chapters = useMemo(() => buildChapterStats(state), [state]);
  const challengeCats = useMemo(() => buildChallengeCategoryStats(state), [state]);
  const timeline = useMemo(() => buildTimeline(state, 14), [state]);
  const recentChallenges = useMemo(() => buildRecentChallenges(state), [state]);

  const overallPct = totalLessons === 0 ? 0 : Math.round((lessonsCompleted / totalLessons) * 100);
  const xpPct =
    summary.xpForNext === 0 ? 0 : Math.round((summary.xpInLevel / summary.xpForNext) * 100);

  return (
    <div className="h-full flex flex-col bg-background overflow-y-auto">
      <div className="mx-auto max-w-6xl w-full px-4 md:px-6 py-8 md:py-10 flex-1 space-y-8">
        {/* ── Header ──────────────────────────────────────────────────────── */}
        <header className="flex items-start justify-between gap-4 flex-wrap">
          <div>
            <div className="text-xs font-bold uppercase tracking-widest text-primary">
              Nhật ký phòng thí nghiệm
            </div>
            <h1 className="text-3xl md:text-4xl font-display font-bold mt-1">
              Hành trình hoá học của bạn
            </h1>
            <p className="text-muted-foreground mt-1.5 text-sm md:text-base">
              Dashboard tổng hợp tiến độ học, hoạt động phòng lab và thành tích.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button asChild variant="outline" className="rounded-full">
              <Link to="/learn">📚 Lộ trình học</Link>
            </Button>
            <Button asChild className="rounded-full bg-gradient-primary shadow-glow">
              <Link to="/lab/ar">⚗️ Vào Lab</Link>
            </Button>
          </div>
        </header>

        {/* ── Hero summary ────────────────────────────────────────────────── */}
        <section className="rounded-3xl border border-border/60 bg-card/60 backdrop-blur-xl shadow-soft overflow-hidden relative">
          <div className="absolute inset-0 bg-[url('https://grainy-gradients.vercel.app/noise.svg')] opacity-[0.03] mix-blend-overlay pointer-events-none" />
          <div className="absolute -top-24 -right-24 size-72 rounded-full bg-primary/10 blur-3xl pointer-events-none" />
          <div className="absolute -bottom-24 -left-24 size-72 rounded-full bg-purple-500/10 blur-3xl pointer-events-none" />

          <div className="relative grid lg:grid-cols-[auto_1fr] gap-6 p-6 md:p-8">
            {/* Level radial */}
            <div className="flex items-center gap-5">
              <div className="size-28 md:size-32 relative shrink-0">
                <ResponsiveContainer width="100%" height="100%">
                  <RadialBarChart
                    innerRadius="70%"
                    outerRadius="100%"
                    data={[{ name: "xp", value: xpPct, fill: "url(#level-grad)" }]}
                    startAngle={90}
                    endAngle={-270}
                  >
                    <defs>
                      <linearGradient id="level-grad" x1="0" y1="0" x2="1" y2="1">
                        <stop offset="0%" stopColor="#2dd4bf" />
                        <stop offset="100%" stopColor="#a78bfa" />
                      </linearGradient>
                    </defs>
                    <PolarAngleAxis type="number" domain={[0, 100]} tick={false} />
                    <RadialBar
                      background={{ fill: "rgba(255,255,255,0.06)" }}
                      dataKey="value"
                      cornerRadius={20}
                    />
                  </RadialBarChart>
                </ResponsiveContainer>
                <div className="absolute inset-0 flex flex-col items-center justify-center">
                  <div className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
                    Cấp
                  </div>
                  <div className="text-3xl md:text-4xl font-display font-bold text-foreground tabular-nums">
                    {summary.level + 1}
                  </div>
                </div>
              </div>
              <div className="min-w-0">
                <div className="text-xs font-bold uppercase tracking-widest text-primary">
                  Danh hiệu
                </div>
                <div className="text-xl md:text-2xl font-display font-bold mt-0.5 truncate">
                  {summary.levelTitle}
                </div>
                <div className="mt-3 flex items-center gap-2 text-xs">
                  <Sparkles className="size-3.5 text-primary" />
                  <span className="font-mono font-bold text-foreground tabular-nums">
                    {summary.totalXp.toLocaleString()} XP
                  </span>
                  <span className="text-muted-foreground">·</span>
                  <span className="text-muted-foreground">
                    {summary.xpInLevel}/{summary.xpForNext} đến cấp tiếp theo
                  </span>
                </div>
                <div className="mt-2 h-1.5 w-full max-w-[260px] rounded-full bg-muted/60 overflow-hidden">
                  <div
                    className="h-full bg-gradient-primary transition-all duration-700"
                    style={{ width: `${xpPct}%` }}
                  />
                </div>
              </div>
            </div>

            {/* KPI grid */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <KpiTile
                icon={<Flame className="size-4 text-orange-500" />}
                label="Streak"
                value={summary.streak === 0 ? "Bắt đầu" : `${summary.streak} ngày`}
                hint={`${summary.activeDays30} ngày học trong 30 ngày qua`}
              />
              <KpiTile
                icon={<BookCheck className="size-4 text-emerald-400" />}
                label="Bài học"
                value={`${lessonsCompleted}/${totalLessons}`}
                hint={`${overallPct}% hoàn thành`}
              />
              <KpiTile
                icon={<Atom className="size-4 text-blue-400" />}
                label="Phân tử"
                value={state.moleculesSpawned.toLocaleString()}
                hint="Đã spawn trong Lab"
              />
              <KpiTile
                icon={<Zap className="size-4 text-yellow-400" />}
                label="Phản ứng"
                value={state.reactionsTriggered.toLocaleString()}
                hint={`${state.wetReactionsTriggered} trong Lab ướt`}
              />
            </div>
          </div>
        </section>

        {/* ── Activity heatmap + Timeline ─────────────────────────────────── */}
        <section className="grid lg:grid-cols-[1.4fr_1fr] gap-4">
          <ActivityHeatmap heatmap={heatmap} streak={streak} active30={summary.activeDays30} />
          <ActivityTimeline timeline={timeline} />
        </section>

        {/* ── Roads + Chapters ────────────────────────────────────────────── */}
        <section className="grid lg:grid-cols-[1fr_1.4fr] gap-4">
          <RoadsCard
            road1={{ done: road1.completed, total: road1.total, percent: road1.percent }}
            road2={{ done: road2.completed, total: road2.total, percent: road2.percent }}
          />
          <ChapterBreakdown chapters={chapters} />
        </section>

        {/* ── Wet-lab challenges ──────────────────────────────────────────── */}
        <section className="grid lg:grid-cols-[1fr_1.4fr] gap-4">
          <ChallengeCategoryCard stats={challengeCats} />
          <ChallengeListCard
            challenges={recentChallenges}
            doneCount={state.wetChallengesCompleted.length}
            totalCount={LAB_CHALLENGES.length}
          />
        </section>

        {/* ── Achievements ────────────────────────────────────────────────── */}
        <section>
          <div className="flex items-center gap-2 mb-4">
            <Trophy className="h-5 w-5 text-primary" />
            <h2 className="text-2xl font-display font-bold">Thành tích</h2>
            <span className="ml-auto text-sm font-bold text-muted-foreground tabular-nums">
              {unlocked.length} / {achievements.length}
            </span>
          </div>
          <div className="rounded-2xl border border-border/50 bg-card/60 p-3 md:p-4 mb-4">
            <div className="h-2 rounded-full bg-muted/60 overflow-hidden">
              <div
                className="h-full bg-gradient-primary transition-all duration-700"
                style={{
                  width: `${achievements.length === 0 ? 0 : Math.round((unlocked.length / achievements.length) * 100)}%`,
                }}
              />
            </div>
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3 md:gap-4">
            {achievements.map((a) => (
              <div
                key={a.id}
                className={`rounded-3xl p-5 border transition relative overflow-hidden ${
                  a.obtained
                    ? "border-primary/50 bg-gradient-to-br from-primary/15 via-card to-card text-foreground shadow-soft"
                    : "border-border/50 bg-card/40 text-muted-foreground hover:bg-card/60"
                }`}
              >
                {a.obtained && (
                  <div className="absolute top-3 right-3 text-[9px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                    Đã mở
                  </div>
                )}
                <div className={`text-3xl ${a.obtained ? "" : "grayscale opacity-50"}`}>
                  {a.icon}
                </div>
                <div className="mt-2 font-bold">{a.label}</div>
                <div className={`text-xs mt-1 ${a.obtained ? "text-foreground/70" : ""}`}>
                  {a.desc}
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

// ── KPI tile ──────────────────────────────────────────────────────────────

function KpiTile({
  icon,
  label,
  value,
  hint,
}: {
  icon: React.ReactNode;
  label: string;
  value: string | number;
  hint?: string;
}) {
  return (
    <div className="rounded-2xl border border-border/50 bg-card/60 p-3 md:p-4 hover:bg-card/80 transition">
      <div className="flex items-center gap-2 text-muted-foreground">
        {icon}
        <span className="text-[10px] uppercase tracking-widest font-bold">{label}</span>
      </div>
      <div className="mt-1.5 font-display text-xl md:text-2xl font-bold text-foreground tabular-nums">
        {value}
      </div>
      {hint && <div className="text-[11px] text-muted-foreground mt-0.5 truncate">{hint}</div>}
    </div>
  );
}

// ── Activity heatmap ──────────────────────────────────────────────────────

function ActivityHeatmap({
  heatmap,
  streak,
  active30,
}: {
  heatmap: ReturnType<typeof buildActivityHeatmap>;
  streak: number;
  active30: number;
}) {
  // Month labels — render above the first week of each month change.
  const monthLabels: { weekIdx: number; label: string }[] = [];
  let lastMonth = -1;
  heatmap.forEach((week, i) => {
    const d = new Date(week.weekStart + "T00:00:00");
    if (d.getMonth() !== lastMonth) {
      monthLabels.push({ weekIdx: i, label: `T${d.getMonth() + 1}` });
      lastMonth = d.getMonth();
    }
  });

  return (
    <div className="rounded-3xl border border-border/50 bg-card/60 p-5 md:p-6 shadow-soft">
      <div className="flex items-start justify-between gap-3 flex-wrap mb-4">
        <div>
          <div className="text-xs font-bold uppercase tracking-widest text-primary flex items-center gap-2">
            <Calendar className="size-3.5" /> Hoạt động 12 tuần
          </div>
          <h3 className="text-lg font-display font-bold mt-0.5">Lịch học của bạn</h3>
        </div>
        <div className="flex items-center gap-3 text-xs">
          <Stat label="Streak" value={`${streak} ngày`} accent="text-orange-400" />
          <Stat label="30 ngày qua" value={`${active30} ngày`} accent="text-emerald-400" />
        </div>
      </div>

      <div className="overflow-x-auto -mx-1 px-1 [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
        <div className="inline-block">
          {/* Month labels */}
          <div className="flex pl-7 mb-1.5 gap-[3px]">
            {heatmap.map((_, i) => {
              const m = monthLabels.find((x) => x.weekIdx === i);
              return (
                <div
                  key={i}
                  className="w-[14px] text-[10px] font-bold text-muted-foreground"
                  aria-hidden="true"
                >
                  {m ? m.label : ""}
                </div>
              );
            })}
          </div>
          <div className="flex gap-[3px]">
            {/* Day-of-week labels — show a few to save space */}
            <div className="flex flex-col gap-[3px] pr-1.5 text-[9px] font-bold text-muted-foreground">
              {["", "T2", "", "T4", "", "T6", ""].map((l, i) => (
                <div key={i} className="h-[14px] w-5 leading-[14px]">
                  {l}
                </div>
              ))}
            </div>
            {heatmap.map((week, wi) => (
              <div key={wi} className="flex flex-col gap-[3px]">
                {week.cells.map((cell) => (
                  <div
                    key={cell.iso}
                    title={cell.iso + (cell.active ? " · Đã học" : "")}
                    className={`size-[14px] rounded-[3px] transition-colors ${
                      cell.future
                        ? "bg-muted/20"
                        : cell.active
                          ? cell.today
                            ? "bg-primary shadow-[0_0_8px_rgba(45,212,191,0.6)] ring-1 ring-primary/60"
                            : "bg-primary/80 hover:bg-primary"
                          : cell.today
                            ? "bg-muted/40 ring-1 ring-primary/40"
                            : "bg-muted/40 hover:bg-muted/60"
                    }`}
                  />
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="flex items-center gap-2 text-[10px] text-muted-foreground mt-4 ml-7">
        <span>Ít</span>
        <div className="size-[10px] rounded-[2px] bg-muted/40" />
        <div className="size-[10px] rounded-[2px] bg-primary/30" />
        <div className="size-[10px] rounded-[2px] bg-primary/60" />
        <div className="size-[10px] rounded-[2px] bg-primary" />
        <span>Nhiều</span>
      </div>
    </div>
  );
}

function Stat({ label, value, accent }: { label: string; value: string; accent: string }) {
  return (
    <div className="text-right">
      <div className="text-[10px] uppercase tracking-widest font-bold text-muted-foreground">
        {label}
      </div>
      <div className={`font-mono font-bold ${accent}`}>{value}</div>
    </div>
  );
}

// ── Activity timeline ─────────────────────────────────────────────────────

function ActivityTimeline({ timeline }: { timeline: ReturnType<typeof buildTimeline> }) {
  const totalActive = timeline.filter(
    (t) => t.spawns > 0 || t.reactions > 0 || t.lessons > 0,
  ).length;

  return (
    <div className="rounded-3xl border border-border/50 bg-card/60 p-5 md:p-6 shadow-soft">
      <div className="flex items-start justify-between mb-4 gap-3 flex-wrap">
        <div>
          <div className="text-xs font-bold uppercase tracking-widest text-primary flex items-center gap-2">
            <TrendingUp className="size-3.5" /> 14 ngày qua
          </div>
          <h3 className="text-lg font-display font-bold mt-0.5">Nhịp hoạt động</h3>
        </div>
        <span className="text-xs text-muted-foreground">{totalActive} ngày có hoạt động</span>
      </div>
      <div className="h-44 -mx-2">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={timeline} margin={{ top: 5, right: 8, left: 0, bottom: 0 }}>
            <defs>
              <linearGradient id="spawn-grad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#60a5fa" stopOpacity={0.6} />
                <stop offset="100%" stopColor="#60a5fa" stopOpacity={0} />
              </linearGradient>
              <linearGradient id="reaction-grad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#fbbf24" stopOpacity={0.6} />
                <stop offset="100%" stopColor="#fbbf24" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
            <XAxis
              dataKey="shortLabel"
              fontSize={10}
              tick={{ fill: "rgba(255,255,255,0.5)" }}
              tickLine={false}
              axisLine={false}
            />
            <YAxis
              fontSize={10}
              tick={{ fill: "rgba(255,255,255,0.5)" }}
              tickLine={false}
              axisLine={false}
              width={24}
            />
            <Tooltip
              contentStyle={{
                background: "rgba(17, 24, 39, 0.95)",
                border: "1px solid rgba(255,255,255,0.1)",
                borderRadius: 12,
                fontSize: 12,
              }}
              labelStyle={{ color: "#a78bfa", fontWeight: 700 }}
            />
            <Area
              type="monotone"
              dataKey="spawns"
              stroke="#60a5fa"
              strokeWidth={2}
              fill="url(#spawn-grad)"
              name="Phân tử"
            />
            <Area
              type="monotone"
              dataKey="reactions"
              stroke="#fbbf24"
              strokeWidth={2}
              fill="url(#reaction-grad)"
              name="Phản ứng"
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
      <div className="flex items-center gap-3 text-[11px] text-muted-foreground mt-2">
        <LegendDot color="#60a5fa" label="Phân tử" />
        <LegendDot color="#fbbf24" label="Phản ứng" />
        <span className="ml-auto italic">Trung bình theo ngày học</span>
      </div>
    </div>
  );
}

function LegendDot({ color, label }: { color: string; label: string }) {
  return (
    <div className="flex items-center gap-1.5">
      <span className="size-2 rounded-full" style={{ background: color }} />
      <span>{label}</span>
    </div>
  );
}

// ── Roads card ────────────────────────────────────────────────────────────

function RoadsCard({
  road1,
  road2,
}: {
  road1: { done: number; total: number; percent: number };
  road2: { done: number; total: number; percent: number };
}) {
  const data = [
    {
      name: "Road 2",
      value: road2.percent,
      fill: "#a78bfa",
    },
    {
      name: "Road 1",
      value: road1.percent,
      fill: "#2dd4bf",
    },
  ];
  return (
    <div className="rounded-3xl border border-border/50 bg-card/60 p-5 md:p-6 shadow-soft">
      <div className="text-xs font-bold uppercase tracking-widest text-primary mb-1">
        Lộ trình học
      </div>
      <h3 className="text-lg font-display font-bold mb-4">Tiến độ Road</h3>
      <div className="h-48">
        <ResponsiveContainer width="100%" height="100%">
          <RadialBarChart
            innerRadius="35%"
            outerRadius="100%"
            data={data}
            startAngle={90}
            endAngle={-270}
          >
            <PolarAngleAxis type="number" domain={[0, 100]} tick={false} />
            <RadialBar
              background={{ fill: "rgba(255,255,255,0.05)" }}
              dataKey="value"
              cornerRadius={20}
            />
            <Tooltip
              contentStyle={{
                background: "rgba(17, 24, 39, 0.95)",
                border: "1px solid rgba(255,255,255,0.1)",
                borderRadius: 12,
                fontSize: 12,
              }}
              formatter={(v: number) => `${v}%`}
            />
          </RadialBarChart>
        </ResponsiveContainer>
      </div>
      <div className="space-y-2 mt-2">
        <RoadRow color="#2dd4bf" label="Road 1: Nguyên tố & Liên kết" stat={road1} />
        <RoadRow color="#a78bfa" label="Road 2: Phản ứng Hoá học" stat={road2} />
      </div>
    </div>
  );
}

function RoadRow({
  color,
  label,
  stat,
}: {
  color: string;
  label: string;
  stat: { done: number; total: number; percent: number };
}) {
  return (
    <div className="flex items-center gap-3 text-xs">
      <span className="size-2.5 rounded-full shrink-0" style={{ background: color }} />
      <span className="flex-1 truncate text-foreground font-medium">{label}</span>
      <span className="font-mono font-bold tabular-nums shrink-0">
        {stat.done}/{stat.total}
      </span>
      <span className="font-mono text-muted-foreground tabular-nums shrink-0 w-10 text-right">
        {stat.percent}%
      </span>
    </div>
  );
}

// ── Chapter breakdown ─────────────────────────────────────────────────────

function ChapterBreakdown({ chapters }: { chapters: ReturnType<typeof buildChapterStats> }) {
  return (
    <div className="rounded-3xl border border-border/50 bg-card/60 p-5 md:p-6 shadow-soft">
      <div className="text-xs font-bold uppercase tracking-widest text-primary mb-1">
        Chi tiết chương
      </div>
      <h3 className="text-lg font-display font-bold mb-4">Theo chương sách</h3>
      <div className="space-y-3">
        {chapters.map((ch) => (
          <div key={ch.chapter}>
            <div className="flex items-center justify-between gap-3 mb-1.5">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className={`size-1.5 rounded-full shrink-0 ${
                    ch.roadId === 1 ? "bg-teal-400" : "bg-purple-400"
                  }`}
                />
                <span className="text-xs font-medium truncate">{ch.chapter}</span>
              </div>
              <span className="text-[11px] font-mono font-bold tabular-nums shrink-0 text-muted-foreground">
                {ch.done}/{ch.total} · {ch.percent}%
              </span>
            </div>
            <div className="h-2 rounded-full bg-muted/40 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  ch.roadId === 1
                    ? "bg-gradient-to-r from-teal-400 to-emerald-400"
                    : "bg-gradient-to-r from-purple-400 to-fuchsia-400"
                }`}
                style={{ width: `${ch.percent}%` }}
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ── Challenge category card ───────────────────────────────────────────────

function ChallengeCategoryCard({
  stats,
}: {
  stats: ReturnType<typeof buildChallengeCategoryStats>;
}) {
  const totalDone = stats.reduce((s, x) => s + x.done, 0);
  const totalAll = stats.reduce((s, x) => s + x.total, 0);
  // Build chart-friendly data — value = done out of total (percentage).
  const chartData = stats.map((s) => ({
    name: s.label,
    done: s.done,
    remaining: s.total - s.done,
    fill: s.fill,
  }));

  return (
    <div className="rounded-3xl border border-border/50 bg-card/60 p-5 md:p-6 shadow-soft">
      <div className="flex items-start justify-between gap-3 mb-1">
        <div>
          <div className="text-xs font-bold uppercase tracking-widest text-primary flex items-center gap-2">
            <Beaker className="size-3.5" /> Thử thách Lab ướt
          </div>
          <h3 className="text-lg font-display font-bold mt-0.5">Theo chủ đề</h3>
        </div>
        <span className="text-xs font-mono font-bold text-muted-foreground tabular-nums">
          {totalDone}/{totalAll}
        </span>
      </div>
      <div className="space-y-3 mt-4">
        {chartData.map((d) => {
          const pct =
            d.done + d.remaining === 0 ? 0 : Math.round((d.done / (d.done + d.remaining)) * 100);
          return (
            <div key={d.name}>
              <div className="flex items-center gap-2 text-xs mb-1.5">
                <span className="size-2 rounded-full shrink-0" style={{ background: d.fill }} />
                <span className="font-medium flex-1">{d.name}</span>
                <span className="font-mono text-muted-foreground tabular-nums">
                  {d.done}/{d.done + d.remaining}
                </span>
              </div>
              <div className="h-2 rounded-full bg-muted/40 overflow-hidden">
                <div
                  className="h-full rounded-full transition-all duration-500"
                  style={{ width: `${pct}%`, background: d.fill }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ── Challenge list card ───────────────────────────────────────────────────

function ChallengeListCard({
  challenges,
  doneCount,
  totalCount,
}: {
  challenges: ReturnType<typeof buildRecentChallenges>;
  doneCount: number;
  totalCount: number;
}) {
  return (
    <div className="rounded-3xl border border-border/50 bg-card/60 p-5 md:p-6 shadow-soft">
      <div className="flex items-start justify-between gap-3 mb-4 flex-wrap">
        <div>
          <div className="text-xs font-bold uppercase tracking-widest text-primary flex items-center gap-2">
            <Target className="size-3.5" /> Danh sách thử thách
          </div>
          <h3 className="text-lg font-display font-bold mt-0.5">
            {doneCount}/{totalCount} đã chinh phục
          </h3>
        </div>
        <Button asChild size="sm" variant="outline" className="rounded-full">
          <Link to="/lab/wet">Vào Lab ướt →</Link>
        </Button>
      </div>
      <div className="grid sm:grid-cols-2 gap-2 max-h-[280px] overflow-y-auto pr-1">
        {challenges.map((c) => (
          <div
            key={c.id}
            className={`flex items-start gap-3 rounded-2xl border p-3 transition ${
              c.done
                ? "border-emerald-500/30 bg-emerald-500/5"
                : "border-border/50 bg-card/30 hover:bg-card/50"
            }`}
          >
            <div className="text-xl shrink-0 leading-none">{c.icon}</div>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-bold truncate flex items-center gap-1.5">
                {c.title}
                {c.done && (
                  <span className="text-emerald-400 text-[10px] font-mono shrink-0">✓</span>
                )}
              </div>
              <div className="text-[11px] text-muted-foreground mt-0.5 line-clamp-2">{c.hint}</div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// (No additional exports — this file is the route component itself.)
