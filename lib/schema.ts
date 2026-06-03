import { z } from "zod/v4";

export const CardType = z.enum([
  "analogy",
  "example",
  "probing_question",
  "simulation_prompt",
  "visualization_html",
]);
export type CardType = z.infer<typeof CardType>;

export const SuggestionCard = z.object({
  type: CardType,
  title: z.string(),
  content: z.string(),
  reason: z.string(),
  html: z.string().nullable(),
});
export type SuggestionCard = z.infer<typeof SuggestionCard>;

export const SuggestionResponse = z.object({
  cards: z.array(SuggestionCard),
  stuck_on: z.string().nullable(),
});
export type SuggestionResponse = z.infer<typeof SuggestionResponse>;

export type TranscriptTurn = {
  speaker: "tutor" | "student";
  text: string;
  startedAt: number;
};

export type SessionMeta = {
  lessonMode?: string;
  subject: string;
  topic: string;
  gradeLevel: string;
  studentNotes: string;
};

// BYOK LLM config sent with every suggest request.
export type LLMConfig = {
  presetId: string; // e.g. "anthropic", "openai", "deepseek", "custom"
  apiKey: string;
  model: string;
  baseURL?: string; // override; only used for openai-compat presets
};

export type SuggestRequest = {
  meta: SessionMeta;
  rollingSummary: string;
  recentTranscript: TranscriptTurn[];
  screenshotBase64: string | null;
  llm: LLMConfig;
};
