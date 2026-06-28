import type {
  AuditFinding,
  EvidenceSummary,
  OpportunityDraft,
  RankedOpportunity,
  VideoEvidence,
} from "./schema";

const SCORE_WEIGHTS = {
  demand: 0.18,
  supplyGap: 0.18,
  commercialIntent: 0.16,
  repeatability: 0.13,
  geoValue: 0.1,
  creatorFit: 0.1,
  evidenceQuality: 0.15,
} as const;

function median(values: number[]) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

export function summarizeEvidence(
  evidence: VideoEvidence[],
  queriesRun: number,
): EvidenceSummary {
  return {
    queriesRun,
    videosCollected: evidence.length,
    commentsCollected: evidence.reduce(
      (total, item) => total + item.comments.length,
      0,
    ),
    channelsRepresented: new Set(evidence.map((item) => item.channelId)).size,
    medianViews: Math.round(median(evidence.map((item) => item.views))),
    medianViewsPerDay: Math.round(
      median(evidence.map((item) => item.viewsPerDay)),
    ),
    smallChannelBreakouts: evidence.filter(
      (item) =>
        item.subscribers !== null &&
        item.subscribers < 100_000 &&
        (item.subscriberViewRatio ?? 0) >= 1,
    ).length,
  };
}

export function weightedOpportunityScore(
  opportunity: OpportunityDraft,
  audit: AuditFinding,
) {
  const scores = {
    ...opportunity.scores,
    evidenceQuality: audit.evidenceQuality,
  };
  const raw = Object.entries(SCORE_WEIGHTS).reduce(
    (total, [key, weight]) =>
      total + scores[key as keyof typeof scores] * weight,
    0,
  );
  return Math.max(0, Math.min(100, Math.round(raw - audit.penalty)));
}

export function rankOpportunities(
  opportunities: OpportunityDraft[],
  findings: AuditFinding[],
): RankedOpportunity[] {
  const auditById = new Map(findings.map((item) => [item.opportunityId, item]));

  return opportunities
    .map((opportunity) => {
      const fallback: AuditFinding = {
        opportunityId: opportunity.id,
        verdict: "weak",
        penalty: 30,
        evidenceQuality: 25,
        verifiedEvidenceRefs: [],
        unsupportedClaims: ["The evidence auditor returned no finding."],
        notes: [],
      };
      const audit = auditById.get(opportunity.id) ?? fallback;
      const weightedScore = weightedOpportunityScore(opportunity, audit);
      const confidence: RankedOpportunity["confidence"] =
        audit.verdict === "pass" && weightedScore >= 72
          ? "high"
          : audit.verdict !== "reject" && weightedScore >= 52
            ? "medium"
            : "low";

      return { ...opportunity, weightedScore, confidence, audit };
    })
    .filter((item) => item.audit.verdict !== "reject")
    .sort((a, b) => b.weightedScore - a.weightedScore);
}

export function evidenceSignalScore(item: VideoEvidence) {
  const velocity = Math.log10(item.viewsPerDay + 1) * 18;
  const scale = Math.log10(item.views + 1) * 8;
  const breakout =
    item.subscriberViewRatio === null
      ? 0
      : Math.min(30, item.subscriberViewRatio * 8);
  const discussion = Math.log10(item.commentCount + 1) * 5;
  return velocity + scale + breakout + discussion;
}
