// Preset definitions for BYOK multi-provider support.
// "anthropic" uses the native Anthropic SDK (prompt caching + structured outputs via parse).
// Everything else routes through an OpenAI-compatible endpoint.

export type ProviderKind = "anthropic" | "openai-compat";

export type Preset = {
  id: string;
  label: string;
  kind: ProviderKind;
  baseURL?: string; // only for openai-compat
  defaultModel: string;
  modelHint: string; // shown under the model input
  supportsVision: boolean;
  keyHint: string;
};

export const PRESETS: Preset[] = [
  {
    id: "anthropic",
    label: "Anthropic (Claude)",
    kind: "anthropic",
    defaultModel: "claude-opus-4-7",
    modelHint: "e.g. claude-opus-4-7, claude-sonnet-4-6, claude-haiku-4-5",
    supportsVision: true,
    keyHint: "sk-ant-...",
  },
  {
    id: "openai",
    label: "OpenAI",
    kind: "openai-compat",
    baseURL: "https://api.openai.com/v1",
    defaultModel: "gpt-4o",
    modelHint: "e.g. gpt-4o, gpt-4o-mini, gpt-5",
    supportsVision: true,
    keyHint: "sk-...",
  },
  {
    id: "google",
    label: "Google Gemini",
    kind: "openai-compat",
    baseURL: "https://generativelanguage.googleapis.com/v1beta/openai/",
    defaultModel: "gemini-2.5-flash",
    modelHint: "e.g. gemini-2.5-pro, gemini-2.5-flash",
    supportsVision: true,
    keyHint: "Your Google AI Studio key",
  },
  {
    // V4 Flash — dirt cheap, fast, the "default DeepSeek" for production volume.
    // Vision support is marketed by V4 family but not officially documented in
    // DeepSeek's API feature table — flip to false here if image blocks 400 in
    // your testing. Our openai-compat adapter skips screenshots when this is false.
    id: "deepseek",
    label: "DeepSeek V4 Flash",
    kind: "openai-compat",
    baseURL: "https://api.deepseek.com/v1",
    defaultModel: "deepseek-v4-flash",
    modelHint:
      "deepseek-v4-flash · deepseek-chat (legacy alias, deprecating) · deepseek-reasoner",
    supportsVision: true, // V4 family — tentative; not officially documented yet
    keyHint: "sk-...",
  },
  {
    // V4 Pro — heavier MoE (1.6T params, 49B active). Strongest DeepSeek tier;
    // best for sessions where you want quality closer to Claude Sonnet at a
    // fraction of the cost. Same DeepSeek API key as V4 Flash.
    id: "deepseek-pro",
    label: "DeepSeek V4 Pro",
    kind: "openai-compat",
    baseURL: "https://api.deepseek.com/v1",
    defaultModel: "deepseek-v4-pro",
    modelHint: "deepseek-v4-pro — uses the same DeepSeek API key as V4 Flash",
    supportsVision: true, // V4 family — tentative
    keyHint: "sk-... (same key as V4 Flash)",
  },
  {
    id: "groq",
    label: "Groq",
    kind: "openai-compat",
    baseURL: "https://api.groq.com/openai/v1",
    defaultModel: "llama-3.3-70b-versatile",
    modelHint: "e.g. llama-3.3-70b-versatile, llama-4-scout (vision)",
    supportsVision: false, // depends on model; default 70b is text-only
    keyHint: "gsk_...",
  },
  {
    id: "openrouter",
    label: "OpenRouter",
    kind: "openai-compat",
    baseURL: "https://openrouter.ai/api/v1",
    defaultModel: "anthropic/claude-sonnet-4-6",
    modelHint: "e.g. anthropic/claude-opus-4-7, openai/gpt-4o, google/gemini-2.5-pro",
    supportsVision: true, // depends on routed model; assume yes
    keyHint: "sk-or-...",
  },
  {
    id: "custom",
    label: "Custom (OpenAI-compatible)",
    kind: "openai-compat",
    defaultModel: "",
    modelHint: "Any model id your endpoint accepts",
    supportsVision: true,
    keyHint: "Whatever your endpoint expects",
  },
];

export function getPreset(id: string): Preset | undefined {
  return PRESETS.find((p) => p.id === id);
}
