import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import OpenAI from "openai";
import { z } from "zod/v4";
import { getPreset } from "../providers";
import type { LLMConfig } from "../schema";

// Generic BYOK structured-output caller for coach mode.
// Same provider split as the rest of the app: native Anthropic SDK
// (caching + parse) or any OpenAI-compatible endpoint.

export type CoachUsage = {
  input_tokens: number;
  output_tokens: number;
  cache_read_input_tokens: number;
  cache_creation_input_tokens: number;
};

function cleanJson(raw: string) {
  return raw
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "");
}

export async function callCoachLLM<T>({
  name,
  system,
  user,
  outputSchema,
  llm,
  maxTokens,
}: {
  name: string;
  system: string;
  user: string;
  outputSchema: z.ZodType<T>;
  llm: LLMConfig;
  maxTokens: number;
}): Promise<{ data: T; usage: CoachUsage }> {
  const preset = getPreset(llm.presetId);
  if (!preset) throw new Error(`Unknown LLM preset "${llm.presetId}"`);

  if (preset.kind === "anthropic") {
    const client = new Anthropic({ apiKey: llm.apiKey });
    const response = await client.beta.messages.parse({
      model: llm.model,
      max_tokens: maxTokens,
      thinking: { type: "adaptive" },
      output_config: {
        effort: "medium",
        format: zodOutputFormat(outputSchema),
      },
      system: [
        { type: "text", text: system, cache_control: { type: "ephemeral" } },
      ],
      messages: [{ role: "user", content: user }],
    });
    if (!response.parsed_output) {
      throw new Error(`${name} returned no parsed output`);
    }
    return {
      data: response.parsed_output,
      usage: {
        input_tokens: response.usage.input_tokens,
        output_tokens: response.usage.output_tokens,
        cache_read_input_tokens: response.usage.cache_read_input_tokens ?? 0,
        cache_creation_input_tokens:
          response.usage.cache_creation_input_tokens ?? 0,
      },
    };
  }

  const baseURL = llm.baseURL || preset.baseURL;
  if (!baseURL) {
    throw new Error(
      `No baseURL configured for provider "${llm.presetId}". Set one in Settings.`,
    );
  }
  const client = new OpenAI({
    apiKey: llm.apiKey,
    baseURL,
    dangerouslyAllowBrowser: false,
  });

  const jsonSchema = z.toJSONSchema(outputSchema);
  const messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
    { role: "system", content: system },
    {
      role: "user",
      content:
        `${user}\n\nReturn ONLY one valid JSON object matching this exact schema (no prose, no markdown fences):\n` +
        JSON.stringify(jsonSchema),
    },
  ];

  let completion: OpenAI.Chat.Completions.ChatCompletion;
  try {
    completion = await client.chat.completions.create({
      model: llm.model,
      messages,
      response_format: {
        type: "json_schema",
        json_schema: {
          name: "coach_response",
          schema: jsonSchema as Record<string, unknown>,
        },
      },
      max_tokens: maxTokens,
    });
  } catch {
    completion = await client.chat.completions.create({
      model: llm.model,
      messages,
      response_format: { type: "json_object" },
      max_tokens: maxTokens,
    });
  }

  const raw = completion.choices[0]?.message?.content;
  if (!raw) throw new Error(`${name} returned an empty response`);

  let json: unknown;
  try {
    json = JSON.parse(cleanJson(raw));
  } catch (err) {
    throw new Error(
      `${name} returned invalid JSON: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  const parsed = outputSchema.safeParse(json);
  if (!parsed.success) {
    throw new Error(`${name} response failed validation: ${parsed.error.message}`);
  }

  return {
    data: parsed.data,
    usage: {
      input_tokens: completion.usage?.prompt_tokens ?? 0,
      output_tokens: completion.usage?.completion_tokens ?? 0,
      cache_read_input_tokens:
        completion.usage?.prompt_tokens_details?.cached_tokens ?? 0,
      cache_creation_input_tokens: 0,
    },
  };
}
