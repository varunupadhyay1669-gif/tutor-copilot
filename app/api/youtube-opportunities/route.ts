import { NextResponse } from "next/server";
import { ZodError } from "zod/v4";
import { runOpportunityResearch } from "@/lib/opportunity/agents";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  try {
    const result = await runOpportunityResearch(body);
    return NextResponse.json({ result });
  } catch (error) {
    if (error instanceof ZodError) {
      return NextResponse.json(
        {
          error: `Invalid research configuration: ${error.issues
            .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
            .join("; ")}`,
        },
        { status: 400 },
      );
    }
    const message = error instanceof Error ? error.message : String(error);
    console.error("[/api/youtube-opportunities]", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
