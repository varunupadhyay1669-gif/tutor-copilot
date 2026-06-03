import { NextResponse } from "next/server";
import { callAnthropic } from "@/lib/adapters/anthropic";
import { callOpenAICompat } from "@/lib/adapters/openai";
import { getPreset } from "@/lib/providers";
import type { SuggestRequest } from "@/lib/schema";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: Request) {
  let body: SuggestRequest;
  try {
    body = (await request.json()) as SuggestRequest;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  if (!body.llm || !body.llm.apiKey || !body.llm.model || !body.llm.presetId) {
    return NextResponse.json(
      {
        error:
          "Missing LLM config. Open Settings and set provider, API key, and model.",
      },
      { status: 400 },
    );
  }

  const preset = getPreset(body.llm.presetId);
  if (!preset) {
    return NextResponse.json(
      { error: `Unknown provider preset "${body.llm.presetId}"` },
      { status: 400 },
    );
  }

  try {
    const result =
      preset.kind === "anthropic"
        ? await callAnthropic(body)
        : await callOpenAICompat(body);

    return NextResponse.json({
      result: result.parsed,
      usage: result.usage,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[/api/suggest] provider=${body.llm.presetId} error:`, message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
