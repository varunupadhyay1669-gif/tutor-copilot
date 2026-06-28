import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import OpenAI from "openai";
import type { z } from "zod/v4";
import { getPreset } from "../providers";
import type { ResearchLLMConfig } from "./schema";

export type AgentUsage = {
  inputTokens: number;
  outputTokens: number;
};

function cleanJson(raw: string) {
  return raw
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "");
}

export async function callResearchAgent<T>({
  name,
  system,
  user,
  outputSchema,
  llm,
}: {
  name: string;
  system: string;
  user: string;
  outputSchema: z.ZodType<T>;
  llm: ResearchLLMConfig;
}): Promise<{ data: T; usage: AgentUsage }> {
  const preset = getPreset(llm.presetId);
  if (!preset) throw new Error(`Unknown LLM preset "${llm.presetId}"`);

  if (preset.kind === "anthropic") {
    const client = new Anthropic({ apiKey: llm.apiKey });
    const response = await client.beta.messages.parse({
      model: llm.model,
      max_tokens: 6_000,
      thinking: { type: "adaptive" },
      output_config: {
        effort: "medium",
        format: zodOutputFormat(outputSchema),
      },
      system: [
        {
          type: "text",
          text: system,
          cache_control: { type: "ephemeral" },
        },
      ],
      messages: [{ role: "user", content: user }],
    });
    if (!response.parsed_output) {
      throw new Error(`${name} returned no parsed output`);
    }
    return {
      data: response.parsed_output,
      usage: {
        inputTokens:
          response.usage.input_tokens +
          (response.usage.cache_read_input_tokens ?? 0),
        outputTokens: response.usage.output_tokens,
      },
    };
  }

  const baseURL = llm.baseURL || preset.baseURL;
  if (!baseURL) {
    throw new Error(`No base URL configured for "${llm.presetId}"`);
  }
  const client = new OpenAI({
    apiKey: llm.apiKey,
    baseURL,
    dangerouslyAllowBrowser: false,
  });
  const messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
    { role: "system", content: system },
    {
      role: "user",
      content: `${user}\n\nReturn only one valid JSON object. Do not use markdown fences.`,
    },
  ];

  let completion: OpenAI.Chat.Completions.ChatCompletion;
  try {
    completion = await client.chat.completions.create({
      model: llm.model,
      messages,
      response_format: { type: "json_object" },
      max_tokens: 6_000,
    });
  } catch {
    completion = await client.chat.completions.create({
      model: llm.model,
      messages,
      max_tokens: 6_000,
    });
  }

  const raw = completion.choices[0]?.message?.content;
  if (!raw) throw new Error(`${name} returned an empty response`);

  let json: unknown;
  try {
    json = JSON.parse(cleanJson(raw));
  } catch (error) {
    throw new Error(
      `${name} returned invalid JSON: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }
  const parsed = outputSchema.safeParse(json);
  if (!parsed.success) {
    throw new Error(`${name} response failed validation: ${parsed.error.message}`);
  }

  return {
    data: parsed.data,
    usage: {
      inputTokens: completion.usage?.prompt_tokens ?? 0,
      outputTokens: completion.usage?.completion_tokens ?? 0,
    },
  };
}
