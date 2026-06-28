import { create, all, type MathJsInstance } from "mathjs";
import type {
  LessonPlan,
  MathCheck,
  Move,
  VerifiedLessonPlan,
  VerifiedMove,
} from "./schema";

// "The LLM proposes, the computer disposes."
// Every math claim a move makes is checked numerically before the coach
// ever sees it. A coach with basic math cannot catch model slips, so the
// floor has to be machine-hard.

const math: MathJsInstance = create(all, {});

// Standard mathjs hardening: disable everything that can mutate the
// environment or escape expression-land (we only ever evaluate
// LLM-emitted arithmetic).
const blocked = () => {
  throw new Error("Function is disabled");
};
math.import(
  {
    import: blocked,
    createUnit: blocked,
    evaluate: blocked,
    parse: blocked,
    simplify: blocked,
    derivative: blocked,
  },
  { override: true },
);

const MAX_EXPR_LENGTH = 200;
const TOLERANCE = 1e-6;

function toFiniteNumber(value: unknown): number | null {
  try {
    const n = math.number(value as Parameters<typeof math.number>[0]);
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}

function safeEval(expr: string, scope: Record<string, number>): number | null {
  if (expr.length > MAX_EXPR_LENGTH) return null;
  if (/[;=]/.test(expr)) return null;
  try {
    return toFiniteNumber(math.evaluate(expr, { ...scope }));
  } catch {
    return null;
  }
}

function nearlyEqual(a: number, b: number): boolean {
  const scale = Math.max(1, Math.abs(a), Math.abs(b));
  return Math.abs(a - b) <= TOLERANCE * scale;
}

// Sample values chosen to dodge the usual traps: includes negatives,
// non-integers, and values away from common singularities at 0.
const SAMPLE_VALUES = [2, -1.5, 0.5, 3, -2.25, 1.75, 7, -0.4];

export type CheckResult = { ok: boolean; note: string };

export function checkEquivalence(check: MathCheck): CheckResult {
  const vars = (check.vars ?? []).filter((v) => /^[a-zA-Z][a-zA-Z0-9_]*$/.test(v));

  if (vars.length === 0) {
    const left = safeEval(check.left, {});
    const right = safeEval(check.right, {});
    if (left === null || right === null) {
      return {
        ok: false,
        note: `Could not evaluate "${check.left}" vs "${check.right}"`,
      };
    }
    return nearlyEqual(left, right)
      ? { ok: true, note: `${check.left} = ${check.right} ✓` }
      : {
          ok: false,
          note: `"${check.left}" gives ${left}, but "${check.right}" gives ${right}`,
        };
  }

  // With variables: numeric sampling. All valid samples must agree, and we
  // need at least three valid samples to call it verified.
  let validSamples = 0;
  for (let i = 0; i < SAMPLE_VALUES.length; i++) {
    const scope: Record<string, number> = {};
    vars.forEach((v, j) => {
      scope[v] = SAMPLE_VALUES[(i + j * 3) % SAMPLE_VALUES.length];
    });
    const left = safeEval(check.left, scope);
    const right = safeEval(check.right, scope);
    if (left === null || right === null) continue; // singular point, skip
    validSamples++;
    if (!nearlyEqual(left, right)) {
      const at = vars.map((v) => `${v}=${scope[v]}`).join(", ");
      return {
        ok: false,
        note: `"${check.left}" ≠ "${check.right}" at ${at} (${left} vs ${right})`,
      };
    }
  }

  if (validSamples < 3) {
    return {
      ok: false,
      note: `Could not sample "${check.left}" vs "${check.right}" enough times to verify`,
    };
  }
  return { ok: true, note: `${check.left} ≡ ${check.right} (${validSamples} samples) ✓` };
}

export function verifyMove(move: Move): VerifiedMove {
  if (move.checks.length === 0) {
    return { ...move, verified: null, verifyNote: null };
  }
  const failures: string[] = [];
  for (const check of move.checks) {
    const result = checkEquivalence(check);
    if (!result.ok) failures.push(result.note);
  }
  if (failures.length > 0) {
    return { ...move, verified: false, verifyNote: failures.join(" · ") };
  }
  return {
    ...move,
    verified: true,
    verifyNote: `${move.checks.length} check${move.checks.length === 1 ? "" : "s"} passed`,
  };
}

export function verifyMoves(moves: Move[]): VerifiedMove[] {
  return moves.map(verifyMove);
}

export function verifyPlan(plan: LessonPlan): {
  plan: VerifiedLessonPlan;
  failedCount: number;
} {
  let failedCount = 0;
  const steps = plan.steps.map((step) => {
    const moves = verifyMoves(step.moves);
    failedCount += moves.filter((m) => m.verified === false).length;
    return { title: step.title, goal: step.goal, moves };
  });
  return { plan: { topicSummary: plan.topicSummary, steps }, failedCount };
}
