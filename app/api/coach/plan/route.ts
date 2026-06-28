import { NextResponse } from "next/server";
import { callCoachLLM } from "@/lib/coach/llm";
import { PLANNER_SYSTEM, buildPlanUser } from "@/lib/coach/prompt";
import { LessonPlan, type PlanRequest } from "@/lib/coach/schema";
import { verifyPlan } from "@/lib/coach/verify";

export const runtime = "nodejs";
export const maxDuration = 120;

export async function POST(request: Request) {
  let body: PlanRequest;
  try {
    body = (await request.json()) as PlanRequest;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  if (!body.llm?.apiKey || !body.llm?.model || !body.llm?.presetId) {
    return NextResponse.json(
      { error: "Missing LLM config. Open Settings and set provider, API key, and model." },
      { status: 400 },
    );
  }
  if (!body.meta?.topic) {
    return NextResponse.json(
      { error: "Set today's topic before generating a plan." },
      { status: 400 },
    );
  }

  try {
    const { data, usage } = await callCoachLLM({
      name: "Lesson planner",
      system: PLANNER_SYSTEM,
      user: buildPlanUser(body.meta),
      outputSchema: LessonPlan,
      llm: body.llm,
      maxTokens: 8000,
    });

    // The computer disposes: every math claim is checked before the coach sees it.
    const { plan, failedCount } = verifyPlan(data);

    return NextResponse.json({ plan, failedCount, usage });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[/api/coach/plan] provider=${body.llm.presetId} error:`, message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
