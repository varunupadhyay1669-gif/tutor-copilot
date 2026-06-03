import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { SuggestionResponse, type SuggestRequest } from "../schema";
import {
  SYSTEM_PROMPT,
  buildContextBlocks,
  FINAL_INSTRUCTION,
  type AdapterResult,
} from "../prompt";

export async function callAnthropic(
  req: SuggestRequest,
): Promise<AdapterResult> {
  const client = new Anthropic({ apiKey: req.llm.apiKey });

  const [metaBlock, summaryBlock, transcriptBlock] = buildContextBlocks(req);

  const userContent: Anthropic.Beta.BetaContentBlockParam[] = [
    { type: "text", text: metaBlock, cache_control: { type: "ephemeral" } },
    { type: "text", text: summaryBlock },
    { type: "text", text: transcriptBlock },
  ];

  if (req.screenshotBase64) {
    userContent.push({
      type: "image",
      source: {
        type: "base64",
        media_type: "image/png",
        data: req.screenshotBase64,
      },
    });
  }

  userContent.push({ type: "text", text: FINAL_INSTRUCTION });

  const response = await client.beta.messages.parse({
    model: req.llm.model,
    max_tokens: 4000,
    thinking: { type: "adaptive" },
    output_config: {
      effort: "medium",
      format: zodOutputFormat(SuggestionResponse),
    },
    system: [
      {
        type: "text",
        text: SYSTEM_PROMPT,
        cache_control: { type: "ephemeral" },
      },
    ],
    messages: [{ role: "user", content: userContent }],
  });

  if (!response.parsed_output) {
    throw new Error("Anthropic returned no parsed output");
  }

  return {
    parsed: response.parsed_output,
    usage: {
      input_tokens: response.usage.input_tokens,
      output_tokens: response.usage.output_tokens,
      cache_read_input_tokens: response.usage.cache_read_input_tokens ?? 0,
      cache_creation_input_tokens:
        response.usage.cache_creation_input_tokens ?? 0,
    },
  };
}
