import { NextResponse } from "next/server";
import { callCoachLLM } from "@/lib/coach/llm";
import { MOVE_SYSTEM, buildMoveUser } from "@/lib/coach/prompt";
import { EngineMoves, type MoveRequest, type VerifiedMove } from "@/lib/coach/schema";
import { verifyMoves } from "@/lib/coach/verify";
import { matchGotcha } from "@/lib/coach/gotchas";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: Request) {
  let body: MoveRequest;
  try {
    body = (await request.json()) as MoveRequest;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  if (!body.llm?.apiKey || !body.llm?.model || !body.llm?.presetId) {
    return NextResponse.json(
      { error: "Missing LLM config. Open Settings and set provider, API key, and model." },
      { status: 400 },
    );
  }

  // Fast path: the student tried a canonical trap question. These are utterly
  // predictable, so we answer from the gotcha library with zero latency and
  // zero model risk — and turn the ambush into the best minute of the lesson.
  if (body.event?.type === "question") {
    const gotcha = matchGotcha(body.event.text);
    if (gotcha) {
      const style = body.meta?.languageStyle === "hinglish" ? "hinglish" : "english";
      const move: VerifiedMove = {
        kind: gotcha.boardText ? "write" : "say",
        script: gotcha.script[style],
        boardText: gotcha.boardText,
        expectedAnswer: null,
        tutorNote: gotcha.tutorNote,
        checks: [],
        verified: null,
        verifyNote: null,
      };
      return NextResponse.json({
        result: {
          verdict: "n/a",
          tutorBrief: `Classic trap: "${gotcha.label}" — scripted answer, no AI needed. Deliver it with delight.`,
          moves: [move],
          resumePlan: true,
        },
        usage: null,
        source: "gotcha",
        gotchaId: gotcha.id,
      });
    }
  }

  try {
    const { data, usage } = await callCoachLLM({
      name: "Live engine",
      system: MOVE_SYSTEM,
      user: buildMoveUser(body),
      outputSchema: EngineMoves,
      llm: body.llm,
      maxTokens: 3000,
    });

    const moves = verifyMoves(data.moves);
    return NextResponse.json({
      result: { ...data, moves },
      usage,
      source: "engine",
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[/api/coach/move] provider=${body.llm.presetId} error:`, message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
