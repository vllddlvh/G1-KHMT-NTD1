// src/lib/lab-stats.ts
//
// Derived statistics for the Nhật ký phòng thí nghiệm dashboard.
// Pure helpers over Content_Store snapshots — never mutate, safe to call during
// render. Designed so chart components can stay dumb (just consume arrays of
// records) and the dashboard route stays declarative.

import type { ContentState } from "@/lib/content-store";
import { ALL_LESSONS } from "@/lib/lessons-data";
import {
  LAB_CHALLENGES,
  CHALLENGE_CATEGORY_LABEL,
  type LabChallenge,
  type ChallengeCategory,
} from "@/lib/lab-challenges";

// ── Date helpers ────────────────────────────────────────────────────────────

/** ISO `yyyy-mm-dd` for a Date value. */
function toISO(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** Days between two dates (UTC midnight). Positive when `b` is after `a`. */
function daysBetween(a: Date, b: Date): number {
  const ms = b.getTime() - a.getTime();
  return Math.round(ms / (24 * 60 * 60 * 1000));
}

// ── Activity heatmap ────────────────────────────────────────────────────────
// 12 weeks × 7 days, ending on the current week (today on the right).
// Each cell is binary (active or not) but the heatmap colors fade by recency.

export interface HeatmapCell {
  iso: string;
  /** Day-of-week label (CN, T2..). */
  dow: string;
  active: boolean;
  /** True if this is today. */
  today: boolean;
  /** True if this is a future date past today (greyed out in UI). */
  future: boolean;
}

export interface HeatmapWeek {
  weekStart: string;
  /** 7 entries Sun..Sat. */
  cells: HeatmapCell[];
}

const DOW_LABEL = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];

/**
 * Build a 12-week heatmap of activity. Weeks start on Sunday so the rightmost
 * column always contains today. Returns chronological order (oldest week first).
 */
export function buildActivityHeatmap(state: ContentState, weeks = 12): HeatmapWeek[] {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const todayISO = toISO(today);

  const todayDow = today.getDay(); // 0..6 (Sun..Sat)
  const totalDays = weeks * 7;

  // The end of the heatmap is the Saturday of this week so the column is full.
  const endDate = new Date(today);
  endDate.setDate(endDate.getDate() + (6 - todayDow));

  const startDate = new Date(endDate);
  startDate.setDate(startDate.getDate() - (totalDays - 1));

  const activeSet = new Set(state.activityDates);

  const result: HeatmapWeek[] = [];
  for (let w = 0; w < weeks; w++) {
    const weekStart = new Date(startDate);
    weekStart.setDate(weekStart.getDate() + w * 7);
    const cells: HeatmapCell[] = [];
    for (let d = 0; d < 7; d++) {
      const cellDate = new Date(weekStart);
      cellDate.setDate(cellDate.getDate() + d);
      const iso = toISO(cellDate);
      cells.push({
        iso,
        dow: DOW_LABEL[d],
        active: activeSet.has(iso),
        today: iso === todayISO,
        future: cellDate > today,
      });
    }
    result.push({ weekStart: toISO(weekStart), cells });
  }
  return result;
}

/** Active days in the last N days (inclusive of today). */
export function activeDaysInWindow(state: ContentState, windowDays = 30): number {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const start = new Date(today);
  start.setDate(start.getDate() - (windowDays - 1));
  return state.activityDates.filter((iso) => {
    const d = new Date(iso + "T00:00:00");
    return d >= start && d <= today;
  }).length;
}

// ── Cross-cutting summary ───────────────────────────────────────────────────

export interface DashboardSummary {
  /** 0..N — driven by total lessons completed + reactions triggered. */
  level: number;
  /** Title for the current level ("Tập sự", "Nhà giả kim"...). */
  levelTitle: string;
  /** XP earned in current level. */
  xpInLevel: number;
  /** XP needed for next level. */
  xpForNext: number;
  /** Total XP across the entire journey. */
  totalXp: number;
  /** Active days in the last 30 days. */
  activeDays30: number;
  /** Streak — pulled directly from `getStreak`. */
  streak: number;
}

const LEVEL_TITLES = [
  "Tập sự",
  "Người học việc",
  "Nhà thực nghiệm",
  "Nhà giả kim",
  "Nhà hoá học",
  "Bậc thầy phòng lab",
  "Ứng viên Nobel",
];

/**
 * Map total XP → level info. We use a simple geometric progression so early
 * levels feel rewarding but later levels still take effort. XP earned per:
 *   - lesson completed: 30
 *   - reaction triggered: 5
 *   - molecule spawned: 1
 *   - wet challenge completed: 25
 */
export function buildSummary(state: ContentState, streak: number): DashboardSummary {
  const lessonsDone = Object.values(state.lessons).filter((l) => l.status === "completed").length;
  const totalXp =
    lessonsDone * 30 +
    state.reactionsTriggered * 5 +
    state.moleculesSpawned * 1 +
    state.wetChallengesCompleted.length * 25;

  // Level boundaries: 0, 50, 150, 350, 650, 1050, 1550, 2150
  let level = 0;
  let xpAtStart = 0;
  let nextBoundary = 50;
  while (totalXp >= nextBoundary && level < LEVEL_TITLES.length - 1) {
    xpAtStart = nextBoundary;
    level += 1;
    // each level needs 50 + 100 * level extra XP
    nextBoundary = xpAtStart + 50 + 100 * level;
  }
  return {
    level,
    levelTitle: LEVEL_TITLES[level] ?? "Bậc thầy phòng lab",
    xpInLevel: totalXp - xpAtStart,
    xpForNext: nextBoundary - xpAtStart,
    totalXp,
    activeDays30: activeDaysInWindow(state, 30),
    streak,
  };
}

// ── Wet-lab breakdown ───────────────────────────────────────────────────────

export interface ChallengeCategoryStat {
  category: ChallengeCategory;
  label: string;
  total: number;
  done: number;
  fill: string;
}

const CATEGORY_FILLS: Record<ChallengeCategory, string> = {
  precipitate: "#3b82f6",
  gas: "#06b6d4",
  neutralize: "#f97316",
  indicator: "#ec4899",
  decompose: "#8b5cf6",
  identify: "#10b981",
};

export function buildChallengeCategoryStats(state: ContentState): ChallengeCategoryStat[] {
  const buckets = new Map<ChallengeCategory, { total: number; done: number }>();
  for (const c of LAB_CHALLENGES) {
    const b = buckets.get(c.category) ?? { total: 0, done: 0 };
    b.total += 1;
    if (state.wetChallengesCompleted.includes(c.id)) b.done += 1;
    buckets.set(c.category, b);
  }
  return Array.from(buckets.entries())
    .map(([category, { total, done }]) => ({
      category,
      label: CHALLENGE_CATEGORY_LABEL[category],
      total,
      done,
      fill: CATEGORY_FILLS[category],
    }))
    .sort((a, b) => b.total - a.total);
}

// ── Road / chapter breakdown ───────────────────────────────────────────────

export interface ChapterStat {
  chapter: string;
  total: number;
  done: number;
  percent: number;
  roadId: 1 | 2;
}

export function buildChapterStats(state: ContentState): ChapterStat[] {
  const map = new Map<string, ChapterStat>();
  for (const lesson of ALL_LESSONS) {
    const key = lesson.chapter;
    const ex = map.get(key);
    if (ex) {
      ex.total += 1;
      if (state.lessons[lesson.id]?.status === "completed") ex.done += 1;
    } else {
      map.set(key, {
        chapter: key,
        total: 1,
        done: state.lessons[lesson.id]?.status === "completed" ? 1 : 0,
        percent: 0,
        roadId: lesson.roadId,
      });
    }
  }
  for (const v of map.values()) {
    v.percent = v.total === 0 ? 0 : Math.round((v.done / v.total) * 100);
  }
  return Array.from(map.values());
}

// ── Compounded activity timeline ────────────────────────────────────────────
// Reasonable approximation: we don't have per-day spawn/reaction counts (the
// store only keeps daily activity flags + cumulative totals). For the
// dashboard we render a sparkline of cumulative spawns/reactions distributed
// evenly across the active days — this gives a sense of pacing without
// requiring a schema migration.

export interface TimelinePoint {
  iso: string;
  shortLabel: string;
  spawns: number;
  reactions: number;
  lessons: number;
}

export function buildTimeline(state: ContentState, windowDays = 14): TimelinePoint[] {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const start = new Date(today);
  start.setDate(start.getDate() - (windowDays - 1));

  const activeSet = new Set(state.activityDates);

  // Distribute totals across active days (cap to last 60 active days for fairness).
  const allActive = state.activityDates.slice().sort();
  const allActiveCount = Math.max(1, allActive.length);
  const totalSpawns = state.moleculesSpawned;
  const totalReactions = state.reactionsTriggered;
  const totalLessons = Object.values(state.lessons).filter((l) => l.status === "completed").length;

  // Per-active-day average (rough — for a sparkline this is enough).
  const perDaySpawns = totalSpawns / allActiveCount;
  const perDayReactions = totalReactions / allActiveCount;
  const perDayLessons = totalLessons / allActiveCount;

  const points: TimelinePoint[] = [];
  for (let i = 0; i < windowDays; i++) {
    const d = new Date(start);
    d.setDate(d.getDate() + i);
    const iso = toISO(d);
    const active = activeSet.has(iso);
    points.push({
      iso,
      shortLabel: `${d.getDate()}/${d.getMonth() + 1}`,
      spawns: active ? Math.round(perDaySpawns) : 0,
      reactions: active ? Math.round(perDayReactions) : 0,
      lessons: active ? Math.round(perDayLessons * 100) / 100 : 0,
    });
  }
  return points;
}

// ── Recently unlocked challenges ────────────────────────────────────────────

export interface RecentChallenge extends LabChallenge {
  done: boolean;
}

/** All challenges, with a `done` flag. Ordered by completion-then-name. */
export function buildRecentChallenges(state: ContentState): RecentChallenge[] {
  return LAB_CHALLENGES.map((c) => ({
    ...c,
    done: state.wetChallengesCompleted.includes(c.id),
  })).sort((a, b) => {
    if (a.done !== b.done) return a.done ? -1 : 1;
    return a.title.localeCompare(b.title, "vi");
  });
}
