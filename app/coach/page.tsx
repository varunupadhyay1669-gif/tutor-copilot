"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PRESETS, getPreset } from "@/lib/providers";
import type { LLMConfig } from "@/lib/schema";
import type {
  CoachMeta,
  Move,
  VerifiedEngineMoves,
  VerifiedLessonPlan,
  VerifiedMove,
} from "@/lib/coach/schema";

const LLM_STORAGE_KEY = "tutorCopilot.llm";
const META_STORAGE_KEY = "tutorCopilot.coachMeta";

type Position = { step: number; move: number };

type Interrupt = {
  brief: string;
  verdict: VerifiedEngineMoves["verdict"];
  moves: VerifiedMove[];
  idx: number;
  resumePlan: boolean;
  source: "engine" | "gotcha";
};

const EMPTY_META: CoachMeta = {
  studentName: "",
  gradeLevel: "Class 6",
  board: "CBSE",
  topic: "",
  languageStyle: "english",
  studentNotes: "",
};

export default function CoachPage() {
  const [hydrated, setHydrated] = useState(false);
  const [llm, setLlm] = useState<LLMConfig>({
    presetId: "anthropic",
    apiKey: "",
    model: "claude-opus-4-7",
  });
  const [meta, setMeta] = useState<CoachMeta>(EMPTY_META);

  const [plan, setPlan] = useState<VerifiedLessonPlan | null>(null);
  const [pos, setPos] = useState<Position>({ step: 0, move: 0 });
  const [interrupt, setInterrupt] = useState<Interrupt | null>(null);
  const [eventLog, setEventLog] = useState<string[]>([]);

  const [planning, setPlanning] = useState(false);
  const [thinking, setThinking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [planWarning, setPlanWarning] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(false);

  // Hydrate config from the same localStorage the main app uses.
  useEffect(() => {
    try {
      const storedLlm = localStorage.getItem(LLM_STORAGE_KEY);
      if (storedLlm) setLlm((p) => ({ ...p, ...JSON.parse(storedLlm) }));
      const storedMeta = localStorage.getItem(META_STORAGE_KEY);
      if (storedMeta) setMeta((p) => ({ ...p, ...JSON.parse(storedMeta) }));
    } catch {
      /* ignore corrupt storage */
    }
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    localStorage.setItem(LLM_STORAGE_KEY, JSON.stringify(llm));
  }, [llm, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    localStorage.setItem(META_STORAGE_KEY, JSON.stringify(meta));
  }, [meta, hydrated]);

  const preset = getPreset(llm.presetId);
  const llmReady = Boolean(llm.apiKey && llm.model && llm.presetId);

  // Flattened forward view for "upcoming" context sent to the engine.
  const flatMoves = useMemo(() => {
    if (!plan) return [] as Array<{ step: number; move: number; m: VerifiedMove }>;
    const out: Array<{ step: number; move: number; m: VerifiedMove }> = [];
    plan.steps.forEach((s, si) =>
      s.moves.forEach((m, mi) => out.push({ step: si, move: mi, m })),
    );
    return out;
  }, [plan]);

  const currentStep = plan?.steps[pos.step] ?? null;
  const plannedMove = currentStep?.moves[pos.move] ?? null;
  const liveMove: VerifiedMove | null = interrupt
    ? (interrupt.moves[interrupt.idx] ?? null)
    : plannedMove;

  const flatIndex = useMemo(
    () => flatMoves.findIndex((f) => f.step === pos.step && f.move === pos.move),
    [flatMoves, pos],
  );
  const atPlanEnd = flatIndex >= 0 && flatIndex === flatMoves.length - 1;

  const pushLog = useCallback((line: string) => {
    setEventLog((prev) => [...prev, line].slice(-12));
  }, []);

  async function generatePlan() {
    if (!llmReady) {
      setError("Set provider, API key, and model in Settings first.");
      setShowSettings(true);
      return;
    }
    if (!meta.topic.trim()) {
      setError("Enter today's topic.");
      return;
    }
    setPlanning(true);
    setError(null);
    setPlanWarning(null);
    try {
      const res = await fetch("/api/coach/plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ meta, llm }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? `Plan endpoint ${res.status}`);
      setPlan(data.plan as VerifiedLessonPlan);
      setPos({ step: 0, move: 0 });
      setInterrupt(null);
      setEventLog([]);
      if (data.failedCount > 0) {
        setPlanWarning(
          `${data.failedCount} move(s) had math that failed verification — they are flagged in red. Regenerate or skip them.`,
        );
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setPlanning(false);
    }
  }

  const advancePlan = useCallback(() => {
    if (!plan) return;
    setPos((p) => {
      const step = plan.steps[p.step];
      if (p.move + 1 < step.moves.length) return { step: p.step, move: p.move + 1 };
      if (p.step + 1 < plan.steps.length) return { step: p.step + 1, move: 0 };
      return p;
    });
  }, [plan]);

  const back = useCallback(() => {
    if (interrupt) {
      setInterrupt((it) => (it && it.idx > 0 ? { ...it, idx: it.idx - 1 } : it));
      if (interrupt.idx === 0) setInterrupt(null);
      return;
    }
    setPos((p) => {
      if (!plan) return p;
      if (p.move > 0) return { step: p.step, move: p.move - 1 };
      if (p.step > 0)
        return { step: p.step - 1, move: plan.steps[p.step - 1].moves.length - 1 };
      return p;
    });
  }, [interrupt, plan]);

  const next = useCallback(() => {
    if (interrupt) {
      if (interrupt.idx + 1 < interrupt.moves.length) {
        setInterrupt({ ...interrupt, idx: interrupt.idx + 1 });
      } else {
        // Finished the interrupt stack.
        setInterrupt(null);
        if (interrupt.resumePlan) advancePlan();
      }
      return;
    }
    advancePlan();
  }, [interrupt, advancePlan]);

  async function sendEvent(
    event:
      | { type: "answer"; text: string }
      | { type: "question"; text: string }
      | { type: "stuck" },
  ) {
    if (!plan || !llmReady) return;
    setThinking(true);
    setError(null);

    const upcoming = flatIndex >= 0 ? flatMoves.slice(flatIndex + 1, flatIndex + 4) : [];
    const reqBody = {
      meta,
      event,
      stepTitle: currentStep?.title ?? "",
      stepGoal: currentStep?.goal ?? "",
      currentMove: (plannedMove as Move | null) ?? null,
      upcomingMoveScripts: upcoming.map((u) => u.m.script),
      recentEvents: eventLog,
      llm,
    };

    const logLine =
      event.type === "answer"
        ? `Student answered: "${event.text}"`
        : event.type === "question"
          ? `Student asked: "${event.text}"`
          : "Student stuck / silent";
    pushLog(logLine);

    try {
      const res = await fetch("/api/coach/move", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(reqBody),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? `Move endpoint ${res.status}`);
      const result = data.result as VerifiedEngineMoves;
      if (!result.moves?.length) {
        setError("Engine returned no moves. Try rephrasing the event.");
        return;
      }
      setInterrupt({
        brief: result.tutorBrief,
        verdict: result.verdict,
        moves: result.moves,
        idx: 0,
        resumePlan: result.resumePlan,
        source: data.source === "gotcha" ? "gotcha" : "engine",
      });
      if (result.verdict !== "n/a") {
        setEventLog((prev) => {
          const copy = [...prev];
          copy[copy.length - 1] = `${logLine} → ${result.verdict}`;
          return copy.slice(-12);
        });
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setThinking(false);
    }
  }

  if (!hydrated) {
    return <div className="min-h-screen bg-zinc-950" />;
  }

  return (
    <div className="min-h-screen bg-[radial-gradient(circle_at_12%_8%,rgba(251,191,36,0.16),transparent_30%),radial-gradient(circle_at_88%_12%,rgba(139,92,246,0.14),transparent_34%),linear-gradient(135deg,#050506_0%,#0e0c14_50%,#070b0d_100%)] text-zinc-100">
      <div className="mx-auto flex min-h-screen max-w-[1080px] flex-col gap-4 px-4 py-6">
        <Header
          llmLabel={preset?.label ?? llm.presetId}
          model={llm.model}
          onSettings={() => setShowSettings((s) => !s)}
        />

        {showSettings && (
          <SettingsPanel llm={llm} setLlm={setLlm} onClose={() => setShowSettings(false)} />
        )}

        {error && (
          <Banner tone="danger">
            <span className="font-medium">Error:</span> {error}
          </Banner>
        )}

        {!plan ? (
          <SetupForm
            meta={meta}
            setMeta={setMeta}
            onGenerate={generatePlan}
            planning={planning}
            llmReady={llmReady}
          />
        ) : (
          <LiveSurface
            plan={plan}
            pos={pos}
            currentStep={currentStep}
            liveMove={liveMove}
            interrupt={interrupt}
            thinking={thinking}
            atPlanEnd={atPlanEnd}
            planWarning={planWarning}
            languageStyle={meta.languageStyle}
            onNext={next}
            onBack={back}
            onEvent={sendEvent}
            onRestart={() => {
              setPlan(null);
              setInterrupt(null);
              setPlanWarning(null);
            }}
            onJump={(step, move) => {
              setInterrupt(null);
              setPos({ step, move });
            }}
            eventLog={eventLog}
          />
        )}
      </div>
    </div>
  );
}

/* ----------------------------- Header ----------------------------- */

function Header({
  llmLabel,
  model,
  onSettings,
}: {
  llmLabel: string;
  model: string;
  onSettings: () => void;
}) {
  return (
    <header className="flex items-center justify-between rounded-2xl border border-white/10 bg-white/[0.04] px-5 py-3 backdrop-blur-xl">
      <div className="flex items-center gap-3">
        <span className="h-2 w-2 rounded-full bg-violet-400 shadow-[0_0_12px_rgba(139,92,246,0.7)]" />
        <div>
          <div className="text-sm font-semibold tracking-tight">Coach Mode</div>
          <div className="text-[11px] text-zinc-500">
            the engine plans · you deliver · the computer checks the maths
          </div>
        </div>
      </div>
      <div className="flex items-center gap-3">
        <div className="hidden text-right sm:block">
          <div className="text-[11px] text-zinc-400">{llmLabel}</div>
          <div className="text-[10px] text-zinc-600">{model || "no model set"}</div>
        </div>
        <button
          onClick={onSettings}
          className="rounded-lg border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs text-zinc-300 transition hover:bg-white/[0.08]"
        >
          Settings
        </button>
        <a
          href="/"
          className="rounded-lg border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs text-zinc-300 transition hover:bg-white/[0.08]"
        >
          Co-Pilot →
        </a>
      </div>
    </header>
  );
}

/* --------------------------- Settings ----------------------------- */

function SettingsPanel({
  llm,
  setLlm,
  onClose,
}: {
  llm: LLMConfig;
  setLlm: (f: (p: LLMConfig) => LLMConfig) => void;
  onClose: () => void;
}) {
  const preset = getPreset(llm.presetId);
  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-5 backdrop-blur-xl">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-sm font-semibold">LLM provider</h2>
        <button onClick={onClose} className="text-xs text-zinc-500 hover:text-zinc-300">
          close
        </button>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="block">
          <span className="mb-1 block text-[11px] uppercase tracking-wide text-zinc-500">
            Provider
          </span>
          <select
            value={llm.presetId}
            onChange={(e) => {
              const p = getPreset(e.target.value);
              setLlm((prev) => ({
                ...prev,
                presetId: e.target.value,
                model: p?.defaultModel ?? prev.model,
              }));
            }}
            className="w-full rounded-lg border border-white/10 bg-zinc-900/70 px-3 py-2 text-sm outline-none focus:border-violet-400/50"
          >
            {PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-[11px] uppercase tracking-wide text-zinc-500">
            Model
          </span>
          <input
            value={llm.model}
            onChange={(e) => setLlm((p) => ({ ...p, model: e.target.value }))}
            placeholder={preset?.defaultModel}
            className="w-full rounded-lg border border-white/10 bg-zinc-900/70 px-3 py-2 text-sm outline-none focus:border-violet-400/50"
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-[11px] uppercase tracking-wide text-zinc-500">
            API key
          </span>
          <input
            type="password"
            value={llm.apiKey}
            onChange={(e) => setLlm((p) => ({ ...p, apiKey: e.target.value }))}
            placeholder={preset?.keyHint}
            className="w-full rounded-lg border border-white/10 bg-zinc-900/70 px-3 py-2 text-sm outline-none focus:border-violet-400/50"
          />
        </label>
      </div>
      <p className="mt-3 text-[11px] text-zinc-600">
        {preset?.modelHint} · Keys live in this browser&apos;s localStorage and are sent
        only to this app&apos;s API routes.
      </p>
    </div>
  );
}

/* --------------------------- Setup form --------------------------- */

const GRADES = [
  "Class 5",
  "Class 6",
  "Class 7",
  "Class 8",
  "Class 9",
  "Class 10",
  "Class 11",
  "Class 12",
];
const BOARDS = ["CBSE", "ICSE", "State Board", "IB", "IGCSE"];

function SetupForm({
  meta,
  setMeta,
  onGenerate,
  planning,
  llmReady,
}: {
  meta: CoachMeta;
  setMeta: (f: (p: CoachMeta) => CoachMeta) => void;
  onGenerate: () => void;
  planning: boolean;
  llmReady: boolean;
}) {
  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-6 backdrop-blur-xl">
      <h1 className="text-lg font-semibold tracking-tight">New lesson</h1>
      <p className="mt-1 text-sm text-zinc-400">
        Tell the engine who you&apos;re teaching. It builds the full run-of-show — every
        sentence, every example, every &quot;your turn&quot; — and verifies the maths before
        you walk in.
      </p>

      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        <Field label="Student name">
          <input
            value={meta.studentName}
            onChange={(e) => setMeta((p) => ({ ...p, studentName: e.target.value }))}
            placeholder="Aarav"
            className="coach-input"
          />
        </Field>
        <Field label="Language style">
          <select
            value={meta.languageStyle}
            onChange={(e) => setMeta((p) => ({ ...p, languageStyle: e.target.value }))}
            className="coach-input"
          >
            <option value="english">Simple English</option>
            <option value="hinglish">Hinglish (Hindi-English mix)</option>
          </select>
        </Field>
        <Field label="Grade">
          <select
            value={meta.gradeLevel}
            onChange={(e) => setMeta((p) => ({ ...p, gradeLevel: e.target.value }))}
            className="coach-input"
          >
            {GRADES.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Board">
          <select
            value={meta.board}
            onChange={(e) => setMeta((p) => ({ ...p, board: e.target.value }))}
            className="coach-input"
          >
            {BOARDS.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Today's topic" full>
          <input
            value={meta.topic}
            onChange={(e) => setMeta((p) => ({ ...p, topic: e.target.value }))}
            placeholder="Adding fractions with the same denominator"
            className="coach-input"
          />
        </Field>
        <Field label="Notes about this student (optional)" full>
          <textarea
            value={meta.studentNotes}
            onChange={(e) => setMeta((p) => ({ ...p, studentNotes: e.target.value }))}
            placeholder="Loves cricket. Gets nervous with word problems. Last time struggled with the idea of a denominator."
            rows={2}
            className="coach-input resize-none"
          />
        </Field>
      </div>

      <div className="mt-5 flex items-center gap-3">
        <button
          onClick={onGenerate}
          disabled={planning || !meta.topic.trim()}
          className="rounded-xl bg-violet-500 px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-violet-500/20 transition hover:bg-violet-400 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {planning ? "Building lesson…" : "Generate lesson plan"}
        </button>
        {!llmReady && (
          <span className="text-xs text-amber-400/90">
            Set your LLM key in Settings first.
          </span>
        )}
      </div>
    </div>
  );
}

function Field({
  label,
  full,
  children,
}: {
  label: string;
  full?: boolean;
  children: React.ReactNode;
}) {
  return (
    <label className={`block ${full ? "sm:col-span-2" : ""}`}>
      <span className="mb-1.5 block text-[11px] uppercase tracking-wide text-zinc-500">
        {label}
      </span>
      {children}
    </label>
  );
}

/* -------------------------- Live surface -------------------------- */

function LiveSurface({
  plan,
  pos,
  currentStep,
  liveMove,
  interrupt,
  thinking,
  atPlanEnd,
  planWarning,
  languageStyle,
  onNext,
  onBack,
  onEvent,
  onRestart,
  onJump,
  eventLog,
}: {
  plan: VerifiedLessonPlan;
  pos: Position;
  currentStep: VerifiedLessonPlan["steps"][number] | null;
  liveMove: VerifiedMove | null;
  interrupt: Interrupt | null;
  thinking: boolean;
  atPlanEnd: boolean;
  planWarning: string | null;
  languageStyle: string;
  onNext: () => void;
  onBack: () => void;
  onEvent: (
    e:
      | { type: "answer"; text: string }
      | { type: "question"; text: string }
      | { type: "stuck" },
  ) => void;
  onRestart: () => void;
  onJump: (step: number, move: number) => void;
  eventLog: string[];
}) {
  const totalMoves = plan.steps.reduce((n, s) => n + s.moves.length, 0);
  const doneMoves =
    plan.steps.slice(0, pos.step).reduce((n, s) => n + s.moves.length, 0) + pos.move + 1;

  return (
    <div className="grid gap-4 lg:grid-cols-12">
      {/* Left rail: lesson map */}
      <aside className="lg:col-span-3">
        <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 backdrop-blur-xl">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-zinc-400">
              Lesson map
            </h3>
            <button
              onClick={onRestart}
              className="text-[11px] text-zinc-500 hover:text-zinc-300"
            >
              new
            </button>
          </div>
          <p className="mb-3 text-[12px] leading-relaxed text-zinc-400">
            {plan.topicSummary}
          </p>
          <ol className="space-y-1.5">
            {plan.steps.map((s, si) => {
              const active = si === pos.step;
              return (
                <li key={si}>
                  <button
                    onClick={() => onJump(si, 0)}
                    className={`w-full rounded-lg px-2.5 py-1.5 text-left text-[12px] transition ${
                      active
                        ? "bg-violet-500/15 text-violet-200"
                        : "text-zinc-400 hover:bg-white/[0.04]"
                    }`}
                  >
                    <span className="mr-1.5 text-zinc-600">{si + 1}.</span>
                    {s.title}
                  </button>
                </li>
              );
            })}
          </ol>
        </div>
      </aside>

      {/* Center: current move */}
      <main className="lg:col-span-6">
        {planWarning && (
          <div className="mb-3">
            <Banner tone="warning">{planWarning}</Banner>
          </div>
        )}

        {interrupt && (
          <div className="mb-3 rounded-2xl border border-sky-400/25 bg-sky-500/[0.07] px-4 py-3">
            <div className="flex items-center gap-2">
              {interrupt.source === "gotcha" ? (
                <Pill tone="violet">scripted answer · instant</Pill>
              ) : (
                <Pill tone="sky">live engine</Pill>
              )}
              {interrupt.verdict !== "n/a" && <VerdictPill verdict={interrupt.verdict} />}
              <span className="text-[11px] text-zinc-500">
                handling {interrupt.idx + 1}/{interrupt.moves.length}
              </span>
            </div>
            <p className="mt-1.5 text-[13px] text-sky-100/90">{interrupt.brief}</p>
          </div>
        )}

        <MoveCard move={liveMove} thinking={thinking} atPlanEnd={atPlanEnd && !interrupt} />

        {/* Navigation */}
        <div className="mt-3 flex items-center justify-between gap-3">
          <button
            onClick={onBack}
            className="rounded-xl border border-white/10 bg-white/[0.04] px-4 py-2.5 text-sm text-zinc-300 transition hover:bg-white/[0.08]"
          >
            ← Back
          </button>
          <div className="text-[11px] text-zinc-500">
            {interrupt
              ? "detour — finish then resume"
              : `move ${doneMoves} of ${totalMoves}`}
          </div>
          <button
            onClick={onNext}
            className="rounded-xl bg-emerald-500 px-6 py-2.5 text-sm font-semibold text-white shadow-lg shadow-emerald-500/20 transition hover:bg-emerald-400"
          >
            {interrupt && interrupt.idx + 1 >= interrupt.moves.length
              ? interrupt.resumePlan
                ? "Resume lesson →"
                : "Done →"
              : "Next →"}
          </button>
        </div>
      </main>

      {/* Right: the panic bar — what the coach reaches for when the student does something */}
      <aside className="lg:col-span-3">
        <EventBar onEvent={onEvent} thinking={thinking} languageStyle={languageStyle} />
        {eventLog.length > 0 && (
          <div className="mt-3 rounded-2xl border border-white/10 bg-white/[0.03] p-3">
            <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
              Session log
            </h3>
            <ul className="space-y-1">
              {eventLog
                .slice()
                .reverse()
                .map((l, i) => (
                  <li key={i} className="text-[11px] leading-snug text-zinc-500">
                    {l}
                  </li>
                ))}
            </ul>
          </div>
        )}
      </aside>
    </div>
  );
}

/* ---------------------------- Move card --------------------------- */

const KIND_META: Record<
  Move["kind"],
  { label: string; tone: string; hint: string }
> = {
  say: { label: "SAY", tone: "text-zinc-300 border-zinc-600/40 bg-zinc-500/10", hint: "Say this out loud" },
  write: { label: "WRITE", tone: "text-sky-300 border-sky-500/40 bg-sky-500/10", hint: "Write on the board, then say it" },
  ask: { label: "ASK", tone: "text-amber-300 border-amber-500/40 bg-amber-500/10", hint: "Ask, then wait for an answer" },
  wait: { label: "WAIT", tone: "text-zinc-400 border-zinc-600/40 bg-zinc-500/10", hint: "Stay quiet — let them work" },
  check: { label: "THEIR TURN", tone: "text-emerald-300 border-emerald-500/40 bg-emerald-500/10", hint: "They solve this one" },
  planted_error: { label: "PLANTED ERROR", tone: "text-rose-300 border-rose-500/40 bg-rose-500/10", hint: "Deliberate mistake — see if they catch it" },
};

function MoveCard({
  move,
  thinking,
  atPlanEnd,
}: {
  move: VerifiedMove | null;
  thinking: boolean;
  atPlanEnd: boolean;
}) {
  if (thinking) {
    return (
      <div className="flex min-h-[260px] items-center justify-center rounded-2xl border border-white/10 bg-white/[0.04] backdrop-blur-xl">
        <div className="flex items-center gap-3 text-sm text-zinc-400">
          <span className="h-2 w-2 animate-pulse rounded-full bg-violet-400" />
          Engine is preparing your next move…
        </div>
      </div>
    );
  }
  if (!move) {
    return (
      <div className="flex min-h-[260px] flex-col items-center justify-center gap-2 rounded-2xl border border-white/10 bg-white/[0.04] p-6 text-center backdrop-blur-xl">
        <div className="text-2xl">✓</div>
        <div className="text-sm font-medium text-zinc-200">Lesson complete</div>
        <div className="text-xs text-zinc-500">
          {atPlanEnd
            ? "You reached the end of the plan. Start a debrief or a new lesson."
            : "No move here."}
        </div>
      </div>
    );
  }

  const km = KIND_META[move.kind];
  const isPlanted = move.kind === "planted_error";

  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.05] p-5 backdrop-blur-xl">
      <div className="flex items-center justify-between">
        <span className={`rounded-md border px-2 py-0.5 text-[10px] font-bold tracking-wider ${km.tone}`}>
          {km.label}
        </span>
        <div className="flex items-center gap-2">
          <VerifyBadge move={move} />
        </div>
      </div>
      <p className="mt-1 text-[11px] text-zinc-500">{km.hint}</p>

      {/* Board text */}
      {move.boardText && (
        <BoardBlock text={move.boardText} planted={isPlanted} />
      )}

      {/* The script to say */}
      <div className="mt-4">
        <div className="mb-1 text-[10px] uppercase tracking-wide text-zinc-500">
          You say
        </div>
        <p className="text-[19px] leading-relaxed text-zinc-50">{move.script}</p>
      </div>

      {/* Expected answer */}
      {move.expectedAnswer && (
        <div className="mt-4 rounded-xl border border-emerald-500/20 bg-emerald-500/[0.06] px-3 py-2">
          <span className="text-[10px] uppercase tracking-wide text-emerald-400/80">
            Listen for
          </span>
          <p className="text-[14px] text-emerald-100">{move.expectedAnswer}</p>
        </div>
      )}

      {/* Tutor note — private */}
      {move.tutorNote && (
        <div className="mt-3 rounded-xl border border-violet-400/20 bg-violet-500/[0.06] px-3 py-2">
          <span className="text-[10px] uppercase tracking-wide text-violet-300/80">
            For you · the student can&apos;t see this
          </span>
          <p className="mt-0.5 whitespace-pre-line text-[13px] leading-relaxed text-violet-100/90">
            {move.tutorNote}
          </p>
        </div>
      )}
    </div>
  );
}

function BoardBlock({ text, planted }: { text: string; planted: boolean }) {
  const [copied, setCopied] = useState(false);
  return (
    <div
      className={`mt-4 rounded-xl border px-4 py-3 ${
        planted ? "border-rose-500/30 bg-rose-500/[0.07]" : "border-sky-500/25 bg-sky-500/[0.06]"
      }`}
    >
      <div className="mb-1 flex items-center justify-between">
        <span
          className={`text-[10px] uppercase tracking-wide ${planted ? "text-rose-300/90" : "text-sky-300/80"}`}
        >
          {planted ? "Write this — yes, it's wrong on purpose" : "Write on the board"}
        </span>
        <button
          onClick={() => {
            void navigator.clipboard?.writeText(text);
            setCopied(true);
            setTimeout(() => setCopied(false), 1200);
          }}
          className="text-[10px] text-zinc-400 hover:text-zinc-200"
        >
          {copied ? "copied" : "copy"}
        </button>
      </div>
      <pre className="whitespace-pre-wrap font-mono text-[16px] leading-relaxed text-zinc-50">
        {text}
      </pre>
    </div>
  );
}

function VerifyBadge({ move }: { move: VerifiedMove }) {
  if (move.verified === null) {
    return <span className="text-[10px] text-zinc-600">no maths to check</span>;
  }
  if (move.verified) {
    return (
      <span
        title={move.verifyNote ?? ""}
        className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-300"
      >
        ✓ maths verified
      </span>
    );
  }
  return (
    <span
      title={move.verifyNote ?? ""}
      className="rounded-md border border-red-500/40 bg-red-500/15 px-2 py-0.5 text-[10px] font-medium text-red-300"
    >
      ⚠ check failed
    </span>
  );
}

/* ---------------------------- Event bar --------------------------- */

function EventBar({
  onEvent,
  thinking,
  languageStyle,
}: {
  onEvent: (
    e:
      | { type: "answer"; text: string }
      | { type: "question"; text: string }
      | { type: "stuck" },
  ) => void;
  thinking: boolean;
  languageStyle: string;
}) {
  const [mode, setMode] = useState<"answer" | "question" | null>(null);
  const [text, setText] = useState("");
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (mode) inputRef.current?.focus();
  }, [mode]);

  function submit() {
    const t = text.trim();
    if (!t || !mode) return;
    onEvent({ type: mode, text: t });
    setText("");
    setMode(null);
  }

  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 backdrop-blur-xl">
      <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-zinc-400">
        Student did something
      </h3>
      <p className="mb-3 text-[11px] text-zinc-500">
        Tap when the student answers, asks, or goes quiet. The engine handles it.
      </p>

      {mode ? (
        <div>
          <input
            ref={inputRef}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") submit();
              if (e.key === "Escape") setMode(null);
            }}
            placeholder={
              mode === "answer"
                ? "type / paste what they said…"
                : languageStyle === "hinglish"
                  ? "their question (Hinglish ok)…"
                  : "their question…"
            }
            className="coach-input"
          />
          <div className="mt-2 flex gap-2">
            <button
              onClick={submit}
              disabled={!text.trim() || thinking}
              className="flex-1 rounded-lg bg-violet-500 px-3 py-2 text-xs font-semibold text-white transition hover:bg-violet-400 disabled:opacity-40"
            >
              Send to engine
            </button>
            <button
              onClick={() => setMode(null)}
              className="rounded-lg border border-white/10 px-3 py-2 text-xs text-zinc-400 hover:bg-white/[0.05]"
            >
              cancel
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          <EventButton
            onClick={() => setMode("answer")}
            disabled={thinking}
            label="Student answered"
            sub="check if it's right"
            tone="emerald"
          />
          <EventButton
            onClick={() => setMode("question")}
            disabled={thinking}
            label="Student asked something"
            sub="off-script question"
            tone="amber"
          />
          <EventButton
            onClick={() => onEvent({ type: "stuck" })}
            disabled={thinking}
            label="Student is stuck"
            sub="silent or lost"
            tone="sky"
          />
        </div>
      )}
    </div>
  );
}

function EventButton({
  onClick,
  disabled,
  label,
  sub,
  tone,
}: {
  onClick: () => void;
  disabled: boolean;
  label: string;
  sub: string;
  tone: "emerald" | "amber" | "sky";
}) {
  const tones: Record<string, string> = {
    emerald: "hover:border-emerald-500/40 hover:bg-emerald-500/[0.08]",
    amber: "hover:border-amber-500/40 hover:bg-amber-500/[0.08]",
    sky: "hover:border-sky-500/40 hover:bg-sky-500/[0.08]",
  };
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={`w-full rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2.5 text-left transition disabled:opacity-40 ${tones[tone]}`}
    >
      <div className="text-[13px] font-medium text-zinc-100">{label}</div>
      <div className="text-[11px] text-zinc-500">{sub}</div>
    </button>
  );
}

/* ----------------------------- Atoms ------------------------------ */

function Banner({
  tone,
  children,
}: {
  tone: "danger" | "warning";
  children: React.ReactNode;
}) {
  const tones = {
    danger: "border-red-500/30 bg-red-500/10 text-red-200",
    warning: "border-amber-500/30 bg-amber-500/10 text-amber-100",
  };
  return (
    <div className={`rounded-xl border px-4 py-2.5 text-[13px] ${tones[tone]}`}>
      {children}
    </div>
  );
}

function Pill({
  tone,
  children,
}: {
  tone: "violet" | "sky";
  children: React.ReactNode;
}) {
  const tones = {
    violet: "border-violet-400/30 bg-violet-500/15 text-violet-200",
    sky: "border-sky-400/30 bg-sky-500/15 text-sky-200",
  };
  return (
    <span
      className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${tones[tone]}`}
    >
      {children}
    </span>
  );
}

function VerdictPill({ verdict }: { verdict: VerifiedEngineMoves["verdict"] }) {
  const map: Record<string, string> = {
    correct: "border-emerald-400/30 bg-emerald-500/15 text-emerald-200",
    partial: "border-amber-400/30 bg-amber-500/15 text-amber-200",
    wrong: "border-rose-400/30 bg-rose-500/15 text-rose-200",
    "n/a": "border-zinc-500/30 bg-zinc-500/15 text-zinc-300",
  };
  return (
    <span className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${map[verdict]}`}>
      {verdict}
    </span>
  );
}
