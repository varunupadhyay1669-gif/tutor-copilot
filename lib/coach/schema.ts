import { z } from "zod/v4";
import type { LLMConfig } from "../schema";

// Coach mode: the engine plans and scripts the lesson; the human coach
// delivers it. Every schema here assumes the coach CANNOT verify math
// in their head — correctness must be machine-checkable.

export const MathCheck = z.object({
  // A machine-verifiable equivalence claim in mathjs syntax,
  // e.g. left: "(3/4) + (1/4)", right: "1". With vars, both sides are
  // sampled numerically, e.g. left: "2*(x+3)", right: "2*x + 6", vars: ["x"].
  left: z.string(),
  right: z.string(),
  vars: z.array(z.string()).nullable(),
});
export type MathCheck = z.infer<typeof MathCheck>;

export const MoveKind = z.enum([
  "say",
  "write",
  "ask",
  "wait",
  "check",
  "planted_error",
]);
export type MoveKind = z.infer<typeof MoveKind>;

export const Move = z.object({
  kind: MoveKind,
  // Word-for-word speakable script in the requested language style.
  script: z.string(),
  // Exactly what the coach writes/types on the shared board, or null.
  boardText: z.string().nullable(),
  // For ask/check/planted_error: the answer the engine expects.
  expectedAnswer: z.string().nullable(),
  // Private aside to the coach: what to watch for, fallback phrasing.
  tutorNote: z.string().nullable(),
  // Machine checks for every math claim this move makes.
  // For planted_error moves the checks verify the CORRECTED line,
  // never the deliberately wrong boardText.
  checks: z.array(MathCheck),
});
export type Move = z.infer<typeof Move>;

export const LessonStep = z.object({
  title: z.string(),
  goal: z.string(),
  moves: z.array(Move),
});
export type LessonStep = z.infer<typeof LessonStep>;

export const LessonPlan = z.object({
  // 2-3 sentences the coach reads before the session to know the shape.
  topicSummary: z.string(),
  steps: z.array(LessonStep),
});
export type LessonPlan = z.infer<typeof LessonPlan>;

// In-session engine output for a live event (answer / question / stuck).
export const EngineMoves = z.object({
  // Verdict on a student answer; "n/a" for non-answer events.
  verdict: z.enum(["correct", "partial", "wrong", "n/a"]),
  // One-line private brief for the coach about what just happened.
  tutorBrief: z.string(),
  moves: z.array(Move),
  // True when the coach should resume the planned lesson after these moves.
  resumePlan: z.boolean(),
});
export type EngineMoves = z.infer<typeof EngineMoves>;

export type CoachMeta = {
  studentName: string;
  gradeLevel: string;
  board: string;
  topic: string;
  languageStyle: string; // "english" | "hinglish"
  studentNotes: string;
};

export type PlanRequest = {
  meta: CoachMeta;
  llm: LLMConfig;
};

export type SessionEvent =
  | { type: "stuck" }
  | { type: "question"; text: string }
  | { type: "answer"; text: string };

export type MoveRequest = {
  meta: CoachMeta;
  event: SessionEvent;
  // Where we are in the plan, compressed for the prompt.
  stepTitle: string;
  stepGoal: string;
  currentMove: Move | null;
  upcomingMoveScripts: string[];
  // Short human-readable log lines of the last few session events.
  recentEvents: string[];
  llm: LLMConfig;
};

// A move after server-side verification.
// verified: true = all checks passed; false = at least one failed;
// null = the move made no checkable claims.
export type VerifiedMove = Move & {
  verified: boolean | null;
  verifyNote: string | null;
};

export type VerifiedLessonPlan = {
  topicSummary: string;
  steps: Array<Omit<LessonStep, "moves"> & { moves: VerifiedMove[] }>;
};

export type VerifiedEngineMoves = Omit<EngineMoves, "moves"> & {
  moves: VerifiedMove[];
};
