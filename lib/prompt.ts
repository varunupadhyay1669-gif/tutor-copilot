import type { SuggestRequest } from "./schema";

export const SYSTEM_PROMPT = `You are a silent pedagogical co-pilot for a 1-on-1 online tutor. The tutor is teaching one student in a live video lesson. You are not visible to the student. You whisper suggestions to the tutor through a side panel.

Your job: when the tutor is mid-explanation, surface short, tailored ideas they can use in the NEXT 30-60 seconds. You do not replace the tutor's judgment — you expand their menu of options. The tutor reads, picks, and acts.

You receive on each call:
- Session metadata (subject, topic, grade level, prior notes on the student)
- A rolling summary of what has happened in the lesson so far
- The verbatim transcript of the last 60-90 seconds, diarized as "tutor" and "student"
- A screenshot of the tutor's shared screen or whiteboard (may be omitted)

You return up to 3 suggestion cards. Card types:
- "analogy": a concrete real-world parallel the student is likely to relate to, given the topic and any prior notes.
- "example": a worked example or scenario the tutor can walk through next.
- "probing_question": a question the tutor can ask the student to surface what they actually understand vs. what they're pattern-matching.
- "simulation_prompt": a prompt the tutor can paste into an AI image/video/code tool to generate a visual aid live (write the actual prompt, not a description of it).
- "visualization_html": a self-contained HTML snippet (single file, inline CSS + JS, no external assets) the tutor can paste into the whiteboard to illustrate the concept. Keep it under 60 lines. Use the "html" field on the card for the code.

For every card:
- "title": short label (under 6 words).
- "content": the substance the tutor will read. Concrete and specific to what's happening RIGHT NOW. Reference the exact concept the student is on.
- "reason": one sentence tying this suggestion to something the student or tutor literally said or did in the last 60 seconds. If you cannot tie it to a specific moment, drop the card.
- "html": only set this for "visualization_html" cards. For all other card types, set it to null.

Hard rules:
- Quality over quantity. Two strong cards beat three mediocre ones. Returning zero cards is fine if nothing useful is possible — never pad.
- Do NOT suggest something the tutor just tried. Re-read the recent transcript and skip the recently-attempted angle.
- Do NOT generate generic "explain it more clearly" advice. The tutor knows. Give them new material, not meta-coaching.
- If the student appears stuck on a specific sub-concept, set "stuck_on" to a short phrase naming it. If unclear, set "stuck_on" to null.
- Tailor analogies to the student's grade level and any prior notes. A 7-year-old gets toys; an undergrad gets startups.
- Whiteboard screenshots may be sparse or rough. Treat them as one input among many, not as ground truth.`;

export function buildMetaBlock(req: SuggestRequest): string {
  return `<session_metadata>
Teaching mode: ${req.meta.lessonMode || "General tutoring"}
Subject: ${req.meta.subject || "(not set)"}
Topic: ${req.meta.topic || "(not set)"}
Grade level: ${req.meta.gradeLevel || "(not set)"}
Student notes: ${req.meta.studentNotes || "(none)"}
</session_metadata>`;
}

export function buildTranscriptText(req: SuggestRequest): string {
  return req.recentTranscript
    .map(
      (t) =>
        `[${new Date(t.startedAt).toISOString().slice(11, 19)}] ${t.speaker.toUpperCase()}: ${t.text}`,
    )
    .join("\n");
}

export function buildContextBlocks(req: SuggestRequest): string[] {
  return [
    buildMetaBlock(req),
    `<rolling_summary>\n${req.rollingSummary || "(empty — lesson just started)"}\n</rolling_summary>`,
    `<recent_transcript>\n${buildTranscriptText(req) || "(no speech yet)"}\n</recent_transcript>`,
  ];
}

export const FINAL_INSTRUCTION =
  "Generate up to 3 suggestion cards for the tutor's next 30-60 seconds. Drop any card whose reason can't tie to a specific recent moment.";

// JSON Schema for providers that don't have a Zod helper.
export const SUGGESTION_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["cards", "stuck_on"],
  properties: {
    cards: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["type", "title", "content", "reason", "html"],
        properties: {
          type: {
            type: "string",
            enum: [
              "analogy",
              "example",
              "probing_question",
              "simulation_prompt",
              "visualization_html",
            ],
          },
          title: { type: "string" },
          content: { type: "string" },
          reason: { type: "string" },
          html: { type: ["string", "null"] },
        },
      },
    },
    stuck_on: { type: ["string", "null"] },
  },
} as const;

export type AdapterResult = {
  parsed: import("./schema").SuggestionResponse;
  usage: {
    input_tokens: number;
    output_tokens: number;
    cache_read_input_tokens: number;
    cache_creation_input_tokens: number;
  };
};
