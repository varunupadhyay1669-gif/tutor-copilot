import { z } from "zod/v4";

export const ResearchLLMConfig = z.object({
  presetId: z.string().min(1),
  apiKey: z.string().min(1),
  model: z.string().min(1),
  baseURL: z.string().optional(),
});
export type ResearchLLMConfig = z.infer<typeof ResearchLLMConfig>;

export const OpportunityResearchRequest = z.object({
  brief: z.string().min(20).max(4_000),
  creatorProfile: z.string().min(10).max(2_000),
  targetMarkets: z.array(z.string()).min(1).max(8),
  seedTerritories: z.array(z.string()).max(12),
  searchCount: z.number().int().min(3).max(8).default(5),
  videosPerSearch: z.number().int().min(5).max(15).default(8),
  recencyMonths: z.number().int().min(3).max(60).default(24),
  youtubeApiKey: z.string().min(1),
  llm: ResearchLLMConfig,
});
export type OpportunityResearchRequest = z.infer<
  typeof OpportunityResearchRequest
>;

export const SearchThesis = z.object({
  query: z.string().min(2),
  rationale: z.string(),
  audience: z.string(),
  market: z.string(),
});
export type SearchThesis = z.infer<typeof SearchThesis>;

export const ScoutResponse = z.object({
  marketThesis: z.string(),
  queries: z.array(SearchThesis).min(3).max(8),
  blindSpots: z.array(z.string()).max(8),
});
export type ScoutResponse = z.infer<typeof ScoutResponse>;

export const CommentEvidence = z.object({
  id: z.string(),
  text: z.string(),
  likes: z.number(),
  publishedAt: z.string(),
});
export type CommentEvidence = z.infer<typeof CommentEvidence>;

export const VideoEvidence = z.object({
  id: z.string(),
  videoId: z.string(),
  query: z.string(),
  title: z.string(),
  description: z.string(),
  url: z.string(),
  channelId: z.string(),
  channelTitle: z.string(),
  publishedAt: z.string(),
  duration: z.string(),
  views: z.number(),
  likes: z.number(),
  commentCount: z.number(),
  subscribers: z.number().nullable(),
  channelVideoCount: z.number().nullable(),
  viewsPerDay: z.number(),
  subscriberViewRatio: z.number().nullable(),
  comments: z.array(CommentEvidence),
});
export type VideoEvidence = z.infer<typeof VideoEvidence>;

export const NeedSignal = z.object({
  id: z.string(),
  label: z.string(),
  audience: z.string(),
  unmetNeed: z.string(),
  evidenceRefs: z.array(z.string()).min(1),
  viewerLanguage: z.array(z.string()).max(5),
  frequency: z.enum(["isolated", "repeated", "pervasive"]),
  urgency: z.enum(["low", "medium", "high"]),
  confidence: z.enum(["low", "medium", "high"]),
});
export type NeedSignal = z.infer<typeof NeedSignal>;

export const NeedMinerResponse = z.object({
  needs: z.array(NeedSignal).max(12),
  negativeFindings: z.array(z.string()).max(8),
});
export type NeedMinerResponse = z.infer<typeof NeedMinerResponse>;

export const ScoreBreakdown = z.object({
  demand: z.number().min(0).max(100),
  supplyGap: z.number().min(0).max(100),
  commercialIntent: z.number().min(0).max(100),
  repeatability: z.number().min(0).max(100),
  geoValue: z.number().min(0).max(100),
  creatorFit: z.number().min(0).max(100),
  evidenceQuality: z.number().min(0).max(100),
});
export type ScoreBreakdown = z.infer<typeof ScoreBreakdown>;

export const OpportunityDraft = z.object({
  id: z.string(),
  title: z.string(),
  targetViewer: z.string(),
  unmetNeed: z.string(),
  channelPromise: z.string(),
  differentiation: z.string(),
  evidenceRefs: z.array(z.string()).min(2),
  needRefs: z.array(z.string()),
  scores: ScoreBreakdown,
  monetization: z.array(z.string()).min(1).max(6),
  contentPillars: z.array(z.string()).min(2).max(6),
  testVideos: z.array(z.string()).min(3).max(8),
  risks: z.array(z.string()).max(6),
  falsificationTest: z.string(),
});
export type OpportunityDraft = z.infer<typeof OpportunityDraft>;

export const StrategistResponse = z.object({
  opportunities: z.array(OpportunityDraft).min(1).max(8),
  rejectedDirections: z.array(z.string()).max(8),
});
export type StrategistResponse = z.infer<typeof StrategistResponse>;

export const AuditFinding = z.object({
  opportunityId: z.string(),
  verdict: z.enum(["pass", "weak", "reject"]),
  penalty: z.number().min(0).max(60),
  evidenceQuality: z.number().min(0).max(100),
  verifiedEvidenceRefs: z.array(z.string()),
  unsupportedClaims: z.array(z.string()).max(8),
  notes: z.array(z.string()).max(8),
});
export type AuditFinding = z.infer<typeof AuditFinding>;

export const AuditorResponse = z.object({
  findings: z.array(AuditFinding),
  portfolioWarnings: z.array(z.string()).max(8),
});
export type AuditorResponse = z.infer<typeof AuditorResponse>;

export type RankedOpportunity = OpportunityDraft & {
  weightedScore: number;
  confidence: "low" | "medium" | "high";
  audit: AuditFinding;
};

export type EvidenceSummary = {
  queriesRun: number;
  videosCollected: number;
  commentsCollected: number;
  channelsRepresented: number;
  medianViews: number;
  medianViewsPerDay: number;
  smallChannelBreakouts: number;
};

export type OpportunityResearchResult = {
  createdAt: string;
  marketThesis: string;
  queries: SearchThesis[];
  blindSpots: string[];
  evidenceSummary: EvidenceSummary;
  evidence: VideoEvidence[];
  needs: NeedSignal[];
  opportunities: RankedOpportunity[];
  rejectedDirections: string[];
  portfolioWarnings: string[];
  methodology: string[];
  usage: {
    inputTokens: number;
    outputTokens: number;
  };
};
