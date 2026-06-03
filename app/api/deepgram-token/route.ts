import { NextResponse } from "next/server";
import { createClient } from "@deepgram/sdk";

export const runtime = "nodejs";

export async function GET(request: Request) {
  // BYOK: prefer the user's key from the header, fall back to env for dev convenience.
  const headerKey = request.headers.get("x-deepgram-key");
  if (headerKey) {
    return NextResponse.json({
      key: headerKey,
      source: "user",
    });
  }

  const apiKey = process.env.DEEPGRAM_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { error: "No Deepgram key provided. Set it in Settings." },
      { status: 400 },
    );
  }

  try {
    const deepgram = createClient(apiKey);

    const { result: projects, error: projectsError } =
      await deepgram.manage.getProjects();
    if (projectsError || !projects?.projects?.length) {
      return NextResponse.json(
        { error: projectsError?.message ?? "No Deepgram projects found" },
        { status: 500 },
      );
    }
    const projectId = projects.projects[0].project_id;

    const { result: key, error: keyError } =
      await deepgram.manage.createProjectKey(projectId, {
        comment: "tutor-copilot ephemeral",
        scopes: ["usage:write"],
        time_to_live_in_seconds: 60,
      });
    if (keyError || !key?.key) {
      return NextResponse.json(
        { error: keyError?.message ?? "Failed to mint ephemeral key" },
        { status: 500 },
      );
    }

    return NextResponse.json({ key: key.key, ttlSeconds: 60 });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("[/api/deepgram-token] error:", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
