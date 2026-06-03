import OpenAI from "openai";
import {
  SuggestionResponse,
  type SuggestRequest,
} from "../schema";
import {
  SYSTEM_PROMPT,
  buildContextBlocks,
  FINAL_INSTRUCTION,
  SUGGESTION_JSON_SCHEMA,
  type AdapterResult,
} from "../prompt";
import { getPreset } from "../providers";

export async function callOpenAICompat(
  req: SuggestRequest,
): Promise<AdapterResult> {
  const preset = getPreset(req.llm.presetId);
  const baseURL = req.llm.baseURL || preset?.baseURL;
  if (!baseURL) {
    throw new Error(
      `No baseURL configured for provider "${req.llm.presetId}". Set one in Settings.`,
    );
  }

  const client = new OpenAI({
    apiKey: req.llm.apiKey,
    baseURL,
    // OpenAI SDK normally blocks browser use; we're in a Next.js route, which is server-side.
    dangerouslyAllowBrowser: false,
  });

  const [metaBlock, summaryBlock, transcriptBlock] = buildContextBlocks(req);

  const userParts: OpenAI.Chat.Completions.ChatCompletionContentPart[] = [
    { type: "text", text: metaBlock },
    { type: "text", text: summaryBlock },
    { type: "text", text: transcriptBlock },
  ];

  const visionOk = preset?.supportsVision !== false;
  if (req.screenshotBase64 && visionOk) {
    userParts.push({
      type: "image_url",
      image_url: { url: `data:image/png;base64,${req.screenshotBase64}` },
    });
  }

  // Strong nudge for non-Anthropic providers to return the right JSON shape.
  userParts.push({
    type: "text",
    text:
      FINAL_INSTRUCTION +
      "\n\nReturn ONLY a single JSON object matching this exact shape (no prose, no markdown fences):\n" +
      JSON.stringify(SUGGESTION_JSON_SCHEMA, null, 2),
  });

  // We try json_schema first (works on OpenAI gpt-4o, Gemini, recent DeepSeek);
  // if the provider rejects it, retry with the universal json_object mode.
  type CompletionResponse = OpenAI.Chat.Completions.ChatCompletion;
  let completion: CompletionResponse;
  try {
    completion = await client.chat.completions.create({
      model: req.llm.model,
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: userParts },
      ],
      response_format: {
        type: "json_schema",
        json_schema: {
          name: "suggestion_response",
          schema: SUGGESTION_JSON_SCHEMA as unknown as Record<string, unknown>,
          strict: true,
        },
      },
      max_tokens: 4000,
    });
  } catch {
    completion = await client.chat.completions.create({
      model: req.llm.model,
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: userParts },
      ],
      response_format: { type: "json_object" },
      max_tokens: 4000,
    });
  }

  const raw = completion.choices[0]?.message?.content;
  if (!raw) {
    throw new Error("Provider returned empty response");
  }

  // Some providers wrap JSON in fences despite instructions; strip if present.
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "");

  let json: unknown;
  try {
    json = JSON.parse(cleaned);
  } catch (err) {
    throw new Error(
      `Provider response was not valid JSON: ${err instanceof Error ? err.message : String(err)}\nRaw: ${cleaned.slice(0, 500)}`,
    );
  }

  const parsed = SuggestionResponse.safeParse(json);
  if (!parsed.success) {
    throw new Error(
      `Provider JSON did not match schema: ${parsed.error.message}`,
    );
  }

  const usage = completion.usage;
  return {
    parsed: parsed.data,
    usage: {
      input_tokens: usage?.prompt_tokens ?? 0,
      output_tokens: usage?.completion_tokens ?? 0,
      // OpenAI exposes prompt_tokens_details.cached_tokens for prefix caching.
      cache_read_input_tokens:
        usage?.prompt_tokens_details?.cached_tokens ?? 0,
      cache_creation_input_tokens: 0,
    },
  };
}
