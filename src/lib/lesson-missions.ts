// src/lib/lesson-missions.ts
//
// Shared lesson-mission matching utilities used by Sim Lab, AR Lab and the
// Lesson page. Centralizing the matchers fixes two long-standing bugs:
//   • Sim Lab never reported reactions/spawns to the lesson tracker.
//   • Many `completionKey` shapes (view:, tools:, compare:, balance:, quiz,
//     manual) had no matcher at all, so those missions could never complete.
//
// Every matcher is pure — callers persist completions via App_State_Store /
// Content_Store. The matchers return `true` only the FIRST time the mission
// becomes complete; callers should still guard against duplicate marking.

import type { Mission } from "@/lib/lessons-data";
import type { Reaction } from "@/lib/chemistry";

// ── Key parsing ─────────────────────────────────────────────────────────────

export type CompletionKind =
  | "react"
  | "balance"
  | "spawn"
  | "view"
  | "compare"
  | "tools"
  | "ar"
  | "sim"
  | "quiz"
  | "manual";

export interface ParsedCompletionKey {
  kind: CompletionKind;
  /** The substring after the first ":" (or "" if absent). */
  target: string;
  /** A numeric target if `target` parses to a finite number, else null. */
  targetNumber: number | null;
  /** A list-style target split on "," (e.g. "compare:Li,Na,K"). */
  targetList: string[];
}

/** Parse a `completionKey` string. Unknown prefixes default to `manual`. */
export function parseCompletionKey(key: string): ParsedCompletionKey {
  const colon = key.indexOf(":");
  const head = colon === -1 ? key : key.slice(0, colon);
  const target = colon === -1 ? "" : key.slice(colon + 1);
  const trimmed = target.trim();
  const num = Number(trimmed);
  const isNum = trimmed !== "" && Number.isFinite(num);

  let kind: CompletionKind;
  switch (head) {
    case "react":
    case "balance":
    case "spawn":
    case "view":
    case "compare":
    case "tools":
    case "ar":
    case "sim":
    case "quiz":
      kind = head;
      break;
    default:
      kind = "manual";
  }

  return {
    kind,
    target: trimmed,
    targetNumber: isNum ? num : null,
    targetList: trimmed
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
  };
}

// ── Reaction / spawn matchers (Sim + AR Labs) ───────────────────────────────

/**
 * Match reaction missions. Supports:
 *   • `react:H2+O2` — needs all listed reactants in the reaction.
 *   • `react:NaCl`  — match by product OR reactant formula.
 *   • `react:5`     — at least N reactions triggered this session.
 *   • `balance:H2O` — same shape as `react:` (treated as reaction-style).
 */
export function missionMatchesReaction(m: Mission, r: Reaction, reactedCount: number): boolean {
  const p = parseCompletionKey(m.completionKey);
  if (p.kind !== "react" && p.kind !== "balance") return false;

  if (p.targetNumber !== null) return reactedCount >= p.targetNumber;

  if (p.target.includes("+")) {
    const needed = p.target
      .split("+")
      .map((s) => s.trim())
      .filter(Boolean);
    return needed.every((n) => r.reactants.includes(n));
  }

  return r.products.includes(p.target) || r.reactants.includes(p.target);
}

/**
 * Match spawn missions. Supports:
 *   • `spawn:Na`  — match by exact formula.
 *   • `spawn:3`   — at least N distinct spawned formulas this session.
 */
export function missionMatchesSpawn(m: Mission, formula: string, spawnedCount: number): boolean {
  const p = parseCompletionKey(m.completionKey);
  if (p.kind !== "spawn") return false;

  if (p.targetNumber !== null) return spawnedCount >= p.targetNumber;
  return formula === p.target;
}

// ── Lesson-page matchers ────────────────────────────────────────────────────

/**
 * `view:Symbol` is completed when the user opens the matching element/molecule
 * in the Lesson page's "Khám phá 3D" tab. Mirrored from the Lab spawn matcher
 * so e.g. `view:H2O` is also completed if the molecule is spawned in the lab.
 */
export function missionMatchesView(m: Mission, viewedKey: string): boolean {
  const p = parseCompletionKey(m.completionKey);
  if (p.kind !== "view") return false;
  if (!p.target) return false;
  // Allow either a single token or a list (rare but supported).
  if (p.targetList.length > 1) return p.targetList.includes(viewedKey);
  return p.target === viewedKey;
}

/**
 * `compare:A,B,C` is completed once the user has visited every listed element
 * in the Lesson page's Explore tab. Caller passes the cumulative set.
 */
export function missionMatchesCompare(m: Mission, viewedSet: Set<string>): boolean {
  const p = parseCompletionKey(m.completionKey);
  if (p.kind !== "compare") return false;
  if (p.targetList.length === 0) return false;
  return p.targetList.every((t) => viewedSet.has(t));
}

/**
 * `tools:periodic-table` — completed when user navigates to the matching tool.
 * Caller passes the slug of the tool that was just opened.
 */
export function missionMatchesTool(m: Mission, toolSlug: string): boolean {
  const p = parseCompletionKey(m.completionKey);
  if (p.kind !== "tools") return false;
  return p.target === toolSlug;
}

/**
 * `quiz` / `quiz:N` — completed once the user answers all (or N) quiz items
 * correctly. Caller passes how many were correct.
 */
export function missionMatchesQuiz(
  m: Mission,
  correctCount: number,
  totalQuestions: number,
): boolean {
  const p = parseCompletionKey(m.completionKey);
  if (p.kind !== "quiz") return false;
  const need = p.targetNumber ?? totalQuestions;
  return correctCount >= need && need > 0;
}

/**
 * Manual-only missions (`manual:*`, `ar:*`, `sim:*`, anything unmatchable
 * automatically). The Lesson page exposes a "Mark as done" affordance for
 * these so learners can still complete the lesson.
 */
export function isManualMission(m: Mission): boolean {
  const p = parseCompletionKey(m.completionKey);
  return p.kind === "manual" || p.kind === "ar" || p.kind === "sim";
}
