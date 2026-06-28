"use client";

import { useEffect, useMemo, useState } from "react";
import { PRESETS, getPreset } from "@/lib/providers";
import type {
  OpportunityResearchResult,
  RankedOpportunity,
  ResearchLLMConfig,
  VideoEvidence,
} from "@/lib/opportunity/schema";

const STORAGE_KEY = "opportunityRadar.config";

const DEFAULT_BRIEF =
  "Find narrow, repeatable YouTube channel opportunities for viewers in high-income English-speaking markets. Prioritize expensive problems, consequential buying decisions, emerging workflows, and underserved audience segments. The goal is dollar-denominated revenue through sponsors, affiliates, products, software, services, or memberships, not only AdSense.";

const DEFAULT_CREATOR =
  "Based in India. Strong English communicator with experience serving US customers remotely. Comfortable researching, explaining complex topics, using AI production tools, and starting faceless or appearing on camera when the opportunity justifies it. Do not assume the channel must involve tutoring or education.";

type StoredConfig = {
  brief: string;
  creatorProfile: string;
  targetMarkets: string;
  seedTerritories: string;
  youtubeApiKey: string;
  searchCount: number;
  videosPerSearch: number;
  recencyMonths: number;
  llm: ResearchLLMConfig;
};

type View = "opportunities" | "evidence" | "method";

const DEFAULT_CONFIG: StoredConfig = {
  brief: DEFAULT_BRIEF,
  creatorProfile: DEFAULT_CREATOR,
  targetMarkets: "US, GB, CA, AU",
  seedTerritories:
    "AI workflows for small businesses\nHigh-stakes consumer buying decisions\nHome ownership and maintenance\nCareer transitions and professional tools\nHealthy aging and family caregiving\nPremium hobbies and enthusiast gear",
  youtubeApiKey: "",
  searchCount: 5,
  videosPerSearch: 8,
  recencyMonths: 24,
  llm: {
    presetId: "anthropic",
    apiKey: "",
    model: "claude-sonnet-4-6",
    baseURL: "",
  },
};

const STAGES = [
  "Designing discriminating searches",
  "Collecting videos and channel statistics",
  "Reading high-signal comment threads",
  "Mining repeated unmet needs",
  "Auditing evidence and ranking theses",
];

function formatNumber(value: number) {
  return new Intl.NumberFormat("en-US", {
    notation: value >= 10_000 ? "compact" : "standard",
    maximumFractionDigits: 1,
  }).format(value);
}

function splitList(value: string) {
  return value
    .split(/[,\n]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function confidenceStyle(confidence: RankedOpportunity["confidence"]) {
  if (confidence === "high") {
    return "border-emerald-400/30 bg-emerald-400/10 text-emerald-200";
  }
  if (confidence === "medium") {
    return "border-amber-400/30 bg-amber-400/10 text-amber-200";
  }
  return "border-rose-400/30 bg-rose-400/10 text-rose-200";
}

function scoreColor(score: number) {
  if (score >= 72) return "bg-emerald-400";
  if (score >= 52) return "bg-amber-400";
  return "bg-rose-400";
}

export default function YouTubeOpportunitiesPage() {
  const [config, setConfig] = useState<StoredConfig>(DEFAULT_CONFIG);
  const [hydrated, setHydrated] = useState(false);
  const [result, setResult] = useState<OpportunityResearchResult | null>(null);
  const [view, setView] = useState<View>("opportunities");
  const [loading, setLoading] = useState(false);
  const [stage, setStage] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [expandedOpportunity, setExpandedOpportunity] = useState<string | null>(
    null,
  );

  useEffect(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored) {
        setConfig({ ...DEFAULT_CONFIG, ...(JSON.parse(stored) as StoredConfig) });
      }
    } catch {
      // A malformed local preference should not block the research UI.
    }
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
    } catch {
      // Local storage can be unavailable in locked-down browser contexts.
    }
  }, [config, hydrated]);

  useEffect(() => {
    if (!loading) {
      setStage(0);
      return;
    }
    const timer = window.setInterval(() => {
      setStage((current) => Math.min(STAGES.length - 1, current + 1));
    }, 5_500);
    return () => window.clearInterval(timer);
  }, [loading]);

  const evidenceById = useMemo(
    () => new Map(result?.evidence.map((item) => [item.id, item]) ?? []),
    [result],
  );

  function updateConfig<K extends keyof StoredConfig>(
    key: K,
    value: StoredConfig[K],
  ) {
    setConfig((current) => ({ ...current, [key]: value }));
  }

  function updateLlm<K extends keyof ResearchLLMConfig>(
    key: K,
    value: ResearchLLMConfig[K],
  ) {
    setConfig((current) => ({
      ...current,
      llm: { ...current.llm, [key]: value },
    }));
  }

  function selectProvider(presetId: string) {
    const preset = getPreset(presetId);
    setConfig((current) => ({
      ...current,
      llm: {
        ...current.llm,
        presetId,
        model: preset?.defaultModel ?? current.llm.model,
        baseURL: preset?.baseURL ?? "",
      },
    }));
  }

  async function runResearch() {
    setLoading(true);
    setError(null);
    setResult(null);
    setView("opportunities");

    try {
      const response = await fetch("/api/youtube-opportunities", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          brief: config.brief,
          creatorProfile: config.creatorProfile,
          targetMarkets: splitList(config.targetMarkets),
          seedTerritories: splitList(config.seedTerritories),
          searchCount: config.searchCount,
          videosPerSearch: config.videosPerSearch,
          recencyMonths: config.recencyMonths,
          youtubeApiKey: config.youtubeApiKey.trim(),
          llm: {
            ...config.llm,
            apiKey: config.llm.apiKey.trim(),
            baseURL: config.llm.baseURL?.trim(),
          },
        }),
      });
      const body = (await response.json()) as {
        result?: OpportunityResearchResult;
        error?: string;
      };
      if (!response.ok || !body.result) {
        throw new Error(body.error || "Research run failed.");
      }
      setResult(body.result);
      setExpandedOpportunity(body.result.opportunities[0]?.id ?? null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setLoading(false);
    }
  }

  function exportResult() {
    if (!result) return;
    const blob = new Blob([JSON.stringify(result, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `youtube-opportunity-research-${result.createdAt.slice(0, 10)}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  const canRun =
    config.brief.trim().length >= 20 &&
    config.creatorProfile.trim().length >= 10 &&
    config.youtubeApiKey.trim() &&
    config.llm.apiKey.trim() &&
    config.llm.model.trim();

  return (
    <main className="min-h-screen bg-[#080a0f] text-zinc-100">
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="absolute -left-40 -top-40 h-[34rem] w-[34rem] rounded-full bg-cyan-500/[0.07] blur-3xl" />
        <div className="absolute right-[-12rem] top-[20rem] h-[32rem] w-[32rem] rounded-full bg-violet-500/[0.07] blur-3xl" />
      </div>

      <div className="relative mx-auto max-w-[1500px] px-5 py-6 lg:px-8">
        <header className="mb-7 flex flex-col gap-5 border-b border-white/10 pb-6 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <div className="mb-3 flex items-center gap-3">
              <span className="grid h-9 w-9 place-items-center rounded-xl border border-cyan-300/20 bg-cyan-300/10 font-mono text-sm font-black text-cyan-200">
                OR
              </span>
              <span className="font-mono text-xs uppercase tracking-[0.24em] text-zinc-500">
                Evidence-first research
              </span>
            </div>
            <h1 className="max-w-3xl text-3xl font-semibold tracking-[-0.04em] text-white sm:text-5xl">
              YouTube Opportunity Radar
            </h1>
            <p className="mt-3 max-w-3xl text-sm leading-6 text-zinc-400 sm:text-base">
              Find narrow channel theses for high-income markets, then force
              every conclusion through citations, uncertainty, and a
              falsification test.
            </p>
          </div>
          <div className="flex gap-2 text-xs text-zinc-500">
            <span className="rounded-full border border-white/10 px-3 py-1.5">
              Official YouTube data
            </span>
            <span className="rounded-full border border-white/10 px-3 py-1.5">
              BYOK
            </span>
          </div>
        </header>

        <div className="grid gap-6 xl:grid-cols-[390px_minmax(0,1fr)]">
          <aside className="h-fit rounded-2xl border border-white/10 bg-white/[0.035] p-5 shadow-2xl shadow-black/20 xl:sticky xl:top-6">
            <div className="mb-5 flex items-center justify-between">
              <div>
                <p className="text-sm font-semibold text-white">Research brief</p>
                <p className="mt-1 text-xs text-zinc-500">
                  Keys stay in this browser.
                </p>
              </div>
              <span className="rounded-full bg-white/[0.06] px-2.5 py-1 font-mono text-[10px] uppercase tracking-wider text-zinc-400">
                Deep run
              </span>
            </div>

            <Field label="Objective">
              <textarea
                value={config.brief}
                onChange={(event) => updateConfig("brief", event.target.value)}
                rows={6}
                className="input resize-y"
              />
            </Field>

            <Field label="Creator constraints">
              <textarea
                value={config.creatorProfile}
                onChange={(event) =>
                  updateConfig("creatorProfile", event.target.value)
                }
                rows={5}
                className="input resize-y"
              />
            </Field>

            <div className="grid grid-cols-2 gap-3">
              <Field label="Markets">
                <input
                  value={config.targetMarkets}
                  onChange={(event) =>
                    updateConfig("targetMarkets", event.target.value)
                  }
                  className="input"
                  placeholder="US, GB, CA, AU"
                />
              </Field>
              <Field label="Recency">
                <select
                  value={config.recencyMonths}
                  onChange={(event) =>
                    updateConfig("recencyMonths", Number(event.target.value))
                  }
                  className="input"
                >
                  <option value={12}>12 months</option>
                  <option value={24}>24 months</option>
                  <option value={36}>36 months</option>
                  <option value={60}>60 months</option>
                </select>
              </Field>
            </div>

            <Field label="Seed territories">
              <textarea
                value={config.seedTerritories}
                onChange={(event) =>
                  updateConfig("seedTerritories", event.target.value)
                }
                rows={5}
                className="input resize-y"
                placeholder="One per line"
              />
            </Field>

            <div className="grid grid-cols-2 gap-3">
              <Field label="Searches">
                <select
                  value={config.searchCount}
                  onChange={(event) =>
                    updateConfig("searchCount", Number(event.target.value))
                  }
                  className="input"
                >
                  {[3, 4, 5, 6, 7, 8].map((value) => (
                    <option key={value} value={value}>
                      {value} queries
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Depth">
                <select
                  value={config.videosPerSearch}
                  onChange={(event) =>
                    updateConfig("videosPerSearch", Number(event.target.value))
                  }
                  className="input"
                >
                  <option value={6}>6 per query</option>
                  <option value={8}>8 per query</option>
                  <option value={10}>10 per query</option>
                  <option value={12}>12 per query</option>
                </select>
              </Field>
            </div>

            <div className="my-5 border-t border-white/10" />

            <Field label="YouTube Data API key">
              <input
                type="password"
                value={config.youtubeApiKey}
                onChange={(event) =>
                  updateConfig("youtubeApiKey", event.target.value)
                }
                className="input"
                placeholder="AIza..."
              />
            </Field>

            <Field label="Analysis provider">
              <select
                value={config.llm.presetId}
                onChange={(event) => selectProvider(event.target.value)}
                className="input"
              >
                {PRESETS.map((preset) => (
                  <option key={preset.id} value={preset.id}>
                    {preset.label}
                  </option>
                ))}
              </select>
            </Field>

            <Field label="LLM API key">
              <input
                type="password"
                value={config.llm.apiKey}
                onChange={(event) => updateLlm("apiKey", event.target.value)}
                className="input"
                placeholder={getPreset(config.llm.presetId)?.keyHint}
              />
            </Field>

            <Field label="Model">
              <input
                value={config.llm.model}
                onChange={(event) => updateLlm("model", event.target.value)}
                className="input"
              />
            </Field>

            {config.llm.presetId === "custom" && (
              <Field label="Base URL">
                <input
                  value={config.llm.baseURL ?? ""}
                  onChange={(event) =>
                    updateLlm("baseURL", event.target.value)
                  }
                  className="input"
                  placeholder="https://..."
                />
              </Field>
            )}

            <button
              type="button"
              disabled={!canRun || loading}
              onClick={runResearch}
              className="mt-2 w-full rounded-xl bg-cyan-300 px-4 py-3 text-sm font-bold text-slate-950 transition hover:bg-cyan-200 disabled:cursor-not-allowed disabled:bg-zinc-800 disabled:text-zinc-500"
            >
              {loading ? "Researching..." : "Run evidence research"}
            </button>
            <p className="mt-3 text-[11px] leading-5 text-zinc-600">
              A five-query run uses roughly 500 YouTube quota units for search,
              plus low-cost metadata and comment requests.
            </p>
          </aside>

          <section className="min-w-0">
            {loading && <LoadingState stage={stage} />}
            {error && <ErrorState message={error} />}
            {!loading && !error && !result && <EmptyState />}
            {!loading && result && (
              <ResearchResults
                result={result}
                view={view}
                setView={setView}
                expandedOpportunity={expandedOpportunity}
                setExpandedOpportunity={setExpandedOpportunity}
                evidenceById={evidenceById}
                exportResult={exportResult}
              />
            )}
          </section>
        </div>
      </div>
    </main>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="mb-4 block">
      <span className="mb-2 block text-[11px] font-medium uppercase tracking-[0.12em] text-zinc-500">
        {label}
      </span>
      {children}
    </label>
  );
}

function LoadingState({ stage }: { stage: number }) {
  return (
    <div className="grid min-h-[680px] place-items-center rounded-2xl border border-white/10 bg-white/[0.025] p-8">
      <div className="w-full max-w-lg">
        <div className="mb-7 flex items-center gap-4">
          <div className="h-11 w-11 animate-spin rounded-full border-2 border-white/10 border-t-cyan-300" />
          <div>
            <p className="font-semibold text-white">{STAGES[stage]}</p>
            <p className="mt-1 text-sm text-zinc-500">
              The agents are building and challenging the evidence chain.
            </p>
          </div>
        </div>
        <div className="space-y-3">
          {STAGES.map((label, index) => (
            <div
              key={label}
              className={`flex items-center gap-3 rounded-xl border px-4 py-3 text-sm transition ${
                index <= stage
                  ? "border-cyan-300/20 bg-cyan-300/[0.06] text-zinc-200"
                  : "border-white/[0.06] text-zinc-600"
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  index < stage
                    ? "bg-emerald-400"
                    : index === stage
                      ? "animate-pulse bg-cyan-300"
                      : "bg-zinc-800"
                }`}
              />
              {label}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function EmptyState() {
  return (
    <div className="min-h-[680px] rounded-2xl border border-white/10 bg-white/[0.025] p-7 sm:p-10">
      <div className="max-w-2xl">
        <span className="font-mono text-xs uppercase tracking-[0.2em] text-cyan-300">
          Research standard
        </span>
        <h2 className="mt-4 text-3xl font-semibold tracking-tight text-white">
          Popular is not the same as underserved.
        </h2>
        <p className="mt-4 leading-7 text-zinc-400">
          This system searches for repeated demand, small-channel breakouts,
          dissatisfied viewer language, missing formats, and monetizable
          problems. It then asks a separate auditor to attack every thesis.
        </p>
      </div>

      <div className="mt-10 grid gap-4 md:grid-cols-2">
        {[
          [
            "01",
            "Query Scout",
            "Turns the objective into searches that expose problems, incumbents, and buying decisions.",
          ],
          [
            "02",
            "Evidence Collector",
            "Collects official video, channel, velocity, breakout, and high-signal comment data.",
          ],
          [
            "03",
            "Needs Miner",
            "Separates recurring unmet needs from views, hype, and isolated complaints.",
          ],
          [
            "04",
            "Evidence Auditor",
            "Invalidates citations, penalizes unsupported claims, and can reject attractive ideas.",
          ],
        ].map(([number, title, copy]) => (
          <div
            key={number}
            className="rounded-2xl border border-white/[0.08] bg-black/20 p-5"
          >
            <span className="font-mono text-xs text-zinc-600">{number}</span>
            <h3 className="mt-4 font-semibold text-zinc-100">{title}</h3>
            <p className="mt-2 text-sm leading-6 text-zinc-500">{copy}</p>
          </div>
        ))}
      </div>

      <div className="mt-8 rounded-2xl border border-amber-300/15 bg-amber-300/[0.04] p-5">
        <p className="text-sm font-medium text-amber-100">
          What this run will not prove
        </p>
        <p className="mt-2 text-sm leading-6 text-zinc-500">
          YouTube search is not complete market research. Sponsor demand,
          affiliate economics, Google search volume, customer interviews, and
          actual test-video performance remain separate validation layers.
        </p>
      </div>
    </div>
  );
}

function ErrorState({ message }: { message: string }) {
  return (
    <div className="rounded-2xl border border-rose-400/20 bg-rose-400/[0.05] p-7">
      <p className="text-sm font-semibold text-rose-200">
        Research run stopped
      </p>
      <p className="mt-2 text-sm leading-6 text-zinc-400">{message}</p>
    </div>
  );
}

function ResearchResults({
  result,
  view,
  setView,
  expandedOpportunity,
  setExpandedOpportunity,
  evidenceById,
  exportResult,
}: {
  result: OpportunityResearchResult;
  view: View;
  setView: (view: View) => void;
  expandedOpportunity: string | null;
  setExpandedOpportunity: (id: string | null) => void;
  evidenceById: Map<string, VideoEvidence>;
  exportResult: () => void;
}) {
  return (
    <div>
      <div className="rounded-2xl border border-white/10 bg-white/[0.035] p-5 sm:p-6">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-cyan-300">
              Market thesis
            </p>
            <p className="mt-3 max-w-4xl text-lg leading-8 text-zinc-200">
              {result.marketThesis}
            </p>
          </div>
          <button
            type="button"
            onClick={exportResult}
            className="shrink-0 rounded-lg border border-white/10 px-3 py-2 text-xs text-zinc-400 transition hover:border-white/20 hover:text-white"
          >
            Export JSON
          </button>
        </div>

        <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
          <Metric label="Searches" value={result.evidenceSummary.queriesRun} />
          <Metric label="Videos" value={result.evidenceSummary.videosCollected} />
          <Metric
            label="Comments"
            value={result.evidenceSummary.commentsCollected}
          />
          <Metric
            label="Channels"
            value={result.evidenceSummary.channelsRepresented}
          />
          <Metric
            label="Median views"
            value={formatNumber(result.evidenceSummary.medianViews)}
          />
          <Metric
            label="Breakouts"
            value={result.evidenceSummary.smallChannelBreakouts}
          />
        </div>
      </div>

      <div className="my-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex rounded-xl border border-white/10 bg-black/20 p-1">
          {(
            [
              ["opportunities", `Ranked (${result.opportunities.length})`],
              ["evidence", `Evidence (${result.evidence.length})`],
              ["method", "Audit trail"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setView(id)}
              className={`rounded-lg px-3 py-2 text-xs font-medium transition ${
                view === id
                  ? "bg-white/10 text-white"
                  : "text-zinc-500 hover:text-zinc-300"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <p className="font-mono text-[10px] uppercase tracking-wider text-zinc-600">
          {new Date(result.createdAt).toLocaleString()}
        </p>
      </div>

      {view === "opportunities" && (
        <div className="space-y-4">
          {result.opportunities.length === 0 && (
            <div className="rounded-2xl border border-amber-300/20 bg-amber-300/[0.04] p-6 text-sm leading-6 text-zinc-400">
              The auditor rejected every proposed opportunity. That is a valid
              result: broaden the evidence packet or change the seed
              territories instead of forcing a recommendation.
            </div>
          )}
          {result.opportunities.map((opportunity, index) => (
            <OpportunityCard
              key={opportunity.id}
              opportunity={opportunity}
              rank={index + 1}
              expanded={expandedOpportunity === opportunity.id}
              onToggle={() =>
                setExpandedOpportunity(
                  expandedOpportunity === opportunity.id
                    ? null
                    : opportunity.id,
                )
              }
              evidenceById={evidenceById}
            />
          ))}
        </div>
      )}

      {view === "evidence" && (
        <div className="space-y-3">
          {result.evidence.map((item) => (
            <EvidenceCard key={item.id} item={item} />
          ))}
        </div>
      )}

      {view === "method" && <MethodView result={result} />}
    </div>
  );
}

function Metric({
  label,
  value,
}: {
  label: string;
  value: string | number;
}) {
  return (
    <div className="rounded-xl border border-white/[0.07] bg-black/20 px-4 py-3">
      <p className="text-xl font-semibold tracking-tight text-white">{value}</p>
      <p className="mt-1 text-[10px] uppercase tracking-wider text-zinc-600">
        {label}
      </p>
    </div>
  );
}

function OpportunityCard({
  opportunity,
  rank,
  expanded,
  onToggle,
  evidenceById,
}: {
  opportunity: RankedOpportunity;
  rank: number;
  expanded: boolean;
  onToggle: () => void;
  evidenceById: Map<string, VideoEvidence>;
}) {
  const scores = Object.entries(opportunity.scores) as [
    keyof RankedOpportunity["scores"],
    number,
  ][];

  return (
    <article className="overflow-hidden rounded-2xl border border-white/10 bg-white/[0.035]">
      <button
        type="button"
        onClick={onToggle}
        className="grid w-full gap-5 p-5 text-left sm:p-6 lg:grid-cols-[72px_minmax(0,1fr)_120px]"
      >
        <div>
          <span className="font-mono text-xs text-zinc-600">#{rank}</span>
          <div className="mt-3 grid h-14 w-14 place-items-center rounded-2xl border border-white/10 bg-black/25">
            <span className="text-xl font-bold text-white">
              {opportunity.weightedScore}
            </span>
          </div>
        </div>
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`rounded-full border px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider ${confidenceStyle(opportunity.confidence)}`}
            >
              {opportunity.confidence} confidence
            </span>
            <span className="rounded-full border border-white/10 px-2.5 py-1 text-[10px] uppercase tracking-wider text-zinc-500">
              audit: {opportunity.audit.verdict}
            </span>
          </div>
          <h2 className="mt-3 text-xl font-semibold tracking-tight text-white sm:text-2xl">
            {opportunity.title}
          </h2>
          <p className="mt-2 text-sm leading-6 text-zinc-400">
            {opportunity.channelPromise}
          </p>
          <p className="mt-3 text-xs text-zinc-600">
            Target: {opportunity.targetViewer}
          </p>
        </div>
        <div className="flex items-start justify-between gap-4 lg:block lg:text-right">
          <span className="text-xs text-zinc-600">Weighted score</span>
          <p className="mt-1 font-mono text-xs text-zinc-500">
            {expanded ? "Collapse" : "Inspect"}
          </p>
        </div>
      </button>

      {expanded && (
        <div className="border-t border-white/[0.08] p-5 sm:p-6">
          <div className="grid gap-6 2xl:grid-cols-[minmax(0,1.1fr)_minmax(320px,0.9fr)]">
            <div className="space-y-6">
              <Detail label="Unmet need" copy={opportunity.unmetNeed} />
              <Detail
                label="Differentiation"
                copy={opportunity.differentiation}
              />

              <div>
                <SectionLabel>Test videos</SectionLabel>
                <div className="grid gap-2">
                  {opportunity.testVideos.map((video, index) => (
                    <div
                      key={video}
                      className="flex gap-3 rounded-xl border border-white/[0.07] bg-black/20 p-3 text-sm leading-6 text-zinc-300"
                    >
                      <span className="font-mono text-xs text-cyan-300">
                        {String(index + 1).padStart(2, "0")}
                      </span>
                      {video}
                    </div>
                  ))}
                </div>
              </div>

              <div className="grid gap-5 md:grid-cols-2">
                <StringList
                  label="Content pillars"
                  items={opportunity.contentPillars}
                />
                <StringList
                  label="Monetization hypotheses"
                  items={opportunity.monetization}
                />
              </div>

              <div className="rounded-xl border border-violet-300/15 bg-violet-300/[0.04] p-4">
                <SectionLabel>Falsification test</SectionLabel>
                <p className="text-sm leading-6 text-zinc-300">
                  {opportunity.falsificationTest}
                </p>
              </div>
            </div>

            <div className="space-y-6">
              <div>
                <SectionLabel>Score anatomy</SectionLabel>
                <div className="space-y-3">
                  {scores.map(([label, score]) => (
                    <div key={label}>
                      <div className="mb-1.5 flex items-center justify-between text-xs">
                        <span className="capitalize text-zinc-500">
                          {label.replace(/([A-Z])/g, " $1")}
                        </span>
                        <span className="font-mono text-zinc-400">{score}</span>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
                        <div
                          className={`h-full rounded-full ${scoreColor(score)}`}
                          style={{ width: `${score}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <SectionLabel>Evidence cited</SectionLabel>
                <div className="space-y-2">
                  {opportunity.audit.verifiedEvidenceRefs.map((ref) => {
                    const item = evidenceById.get(ref);
                    if (!item) return null;
                    return (
                      <a
                        key={ref}
                        href={item.url}
                        target="_blank"
                        rel="noreferrer"
                        className="block rounded-xl border border-white/[0.07] bg-black/20 p-3 transition hover:border-cyan-300/25"
                      >
                        <p className="line-clamp-2 text-sm leading-5 text-zinc-300">
                          {item.title}
                        </p>
                        <p className="mt-2 text-[11px] text-zinc-600">
                          {item.channelTitle} · {formatNumber(item.views)} views ·{" "}
                          {formatNumber(item.viewsPerDay)}/day
                        </p>
                      </a>
                    );
                  })}
                </div>
              </div>

              {(opportunity.audit.unsupportedClaims.length > 0 ||
                opportunity.risks.length > 0) && (
                <div className="rounded-xl border border-rose-300/15 bg-rose-300/[0.035] p-4">
                  <SectionLabel>Risks and weak claims</SectionLabel>
                  <ul className="space-y-2 text-sm leading-6 text-zinc-400">
                    {[
                      ...opportunity.audit.unsupportedClaims,
                      ...opportunity.risks,
                    ].map((risk) => (
                      <li key={risk}>• {risk}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </article>
  );
}

function Detail({ label, copy }: { label: string; copy: string }) {
  return (
    <div>
      <SectionLabel>{label}</SectionLabel>
      <p className="text-sm leading-7 text-zinc-300">{copy}</p>
    </div>
  );
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <p className="mb-3 font-mono text-[10px] uppercase tracking-[0.16em] text-zinc-600">
      {children}
    </p>
  );
}

function StringList({ label, items }: { label: string; items: string[] }) {
  return (
    <div>
      <SectionLabel>{label}</SectionLabel>
      <ul className="space-y-2 text-sm leading-6 text-zinc-400">
        {items.map((item) => (
          <li key={item}>• {item}</li>
        ))}
      </ul>
    </div>
  );
}

function EvidenceCard({ item }: { item: VideoEvidence }) {
  return (
    <article className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-5">
      <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div className="min-w-0">
          <p className="mb-2 font-mono text-[10px] uppercase tracking-wider text-cyan-300/70">
            Search: {item.query}
          </p>
          <a
            href={item.url}
            target="_blank"
            rel="noreferrer"
            className="text-base font-semibold leading-6 text-zinc-100 hover:text-cyan-200"
          >
            {item.title}
          </a>
          <p className="mt-2 text-xs text-zinc-600">
            {item.channelTitle} · Published{" "}
            {new Date(item.publishedAt).toLocaleDateString()}
          </p>
        </div>
        <div className="grid shrink-0 grid-cols-3 gap-2 text-center">
          <TinyMetric label="Views" value={formatNumber(item.views)} />
          <TinyMetric label="Per day" value={formatNumber(item.viewsPerDay)} />
          <TinyMetric
            label="View/sub"
            value={
              item.subscriberViewRatio === null
                ? "n/a"
                : `${item.subscriberViewRatio}x`
            }
          />
        </div>
      </div>

      {item.comments.length > 0 && (
        <div className="mt-4 border-t border-white/[0.06] pt-4">
          <p className="mb-3 text-[10px] uppercase tracking-wider text-zinc-600">
            High-signal comments
          </p>
          <div className="grid gap-2 lg:grid-cols-2">
            {item.comments.slice(0, 4).map((comment) => (
              <blockquote
                key={comment.id}
                className="rounded-xl bg-black/20 p-3 text-xs leading-5 text-zinc-500"
              >
                “{comment.text}”
              </blockquote>
            ))}
          </div>
        </div>
      )}
    </article>
  );
}

function TinyMetric({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-20 rounded-lg border border-white/[0.07] bg-black/20 px-2 py-2">
      <p className="font-mono text-xs text-zinc-300">{value}</p>
      <p className="mt-1 text-[9px] uppercase tracking-wider text-zinc-700">
        {label}
      </p>
    </div>
  );
}

function MethodView({ result }: { result: OpportunityResearchResult }) {
  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-6">
        <SectionLabel>Pipeline</SectionLabel>
        <div className="space-y-3">
          {result.methodology.map((step, index) => (
            <div key={step} className="flex gap-4 text-sm leading-6 text-zinc-400">
              <span className="font-mono text-xs text-cyan-300">
                {String(index + 1).padStart(2, "0")}
              </span>
              {step}
            </div>
          ))}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <AuditList label="Blind spots" items={result.blindSpots} />
        <AuditList
          label="Portfolio warnings"
          items={result.portfolioWarnings}
        />
        <AuditList
          label="Rejected directions"
          items={result.rejectedDirections}
        />
        <AuditList
          label="Agent usage"
          items={[
            `${formatNumber(result.usage.inputTokens)} input tokens`,
            `${formatNumber(result.usage.outputTokens)} output tokens`,
            "YouTube API quota varies primarily with the number of search queries.",
          ]}
        />
      </div>

      <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-6">
        <SectionLabel>Queries run</SectionLabel>
        <div className="space-y-3">
          {result.queries.map((query) => (
            <div
              key={query.query}
              className="rounded-xl border border-white/[0.07] bg-black/20 p-4"
            >
              <p className="text-sm font-medium text-zinc-200">{query.query}</p>
              <p className="mt-2 text-xs leading-5 text-zinc-500">
                {query.rationale}
              </p>
              <p className="mt-2 font-mono text-[10px] uppercase tracking-wider text-zinc-700">
                {query.audience} · {query.market}
              </p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function AuditList({ label, items }: { label: string; items: string[] }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-6">
      <SectionLabel>{label}</SectionLabel>
      {items.length ? (
        <ul className="space-y-2 text-sm leading-6 text-zinc-400">
          {items.map((item) => (
            <li key={item}>• {item}</li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-zinc-600">None reported.</p>
      )}
    </div>
  );
}
