"use client";

// Stable across server render + client hydration. Set NEXT_PUBLIC_BUILD_LABEL
// in CI if you want a commit SHA or timestamp here.
const BUILD_LABEL = process.env.NEXT_PUBLIC_BUILD_LABEL ?? "local";

// Note: in Next.js 15 app router, force-dynamic must be exported from a
// server component. We can't export it here ("use client"). We'll add a
// no-cache header in next.config + a meta tag in layout instead — see
// commit notes. For now this client page is fine since the data lives
// in localStorage and the page itself doesn't need server data.

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import type {
  LLMConfig,
  SessionMeta,
  SuggestionCard,
  SuggestionResponse,
  SuggestRequest,
  TranscriptTurn,
} from "@/lib/schema";
import { PRESETS, getPreset } from "@/lib/providers";
import {
  closeNativeWindow,
  isTauri,
  minimizeNativeWindow,
  onAudioChunk,
  onHighlightHotkey,
  onSuggestHotkey,
  setAlwaysOnTop,
} from "@/lib/tauri";

// Document Picture-in-Picture isn't in TypeScript's DOM lib yet. Declare the
// slice we use so the floating-overlay feature type-checks. Chrome/Edge 116+.
declare global {
  interface DocumentPictureInPicture {
    requestWindow(options?: {
      width?: number;
      height?: number;
    }): Promise<Window>;
    readonly window: Window | null;
  }
  interface Window {
    documentPictureInPicture?: DocumentPictureInPicture;
  }
}

const LLM_STORAGE_KEY = "tutorCopilot.llm";
const DG_STORAGE_KEY = "tutorCopilot.deepgramKey";

const TRANSCRIPT_WINDOW_MS = 5 * 60 * 1000;
const SCREENSHOT_INTERVAL_MS = 15_000;
const SUGGEST_INTERVAL_MS = 30_000;
const RECENT_TRANSCRIPT_MS = 90_000;
const AUDIO_RECORDER_MIME_TYPES = [
  "audio/webm;codecs=opus",
  "audio/webm",
  "audio/mp4",
  "audio/ogg;codecs=opus",
];

type Status = "idle" | "starting" | "live" | "error";
type CheckStatus = "idle" | "checking" | "ok" | "error";

type Speaker = "tutor" | "student";

type UsageInfo = {
  input_tokens: number;
  output_tokens: number;
  cache_read_input_tokens: number;
  cache_creation_input_tokens: number;
};

type LogEvent = {
  id: number;
  t: number;
  kind: "info" | "ok" | "warn" | "error";
  message: string;
};

function cleanSecret(value: string) {
  return value.trim();
}

function getSupportedAudioMimeType() {
  if (
    typeof MediaRecorder === "undefined" ||
    typeof MediaRecorder.isTypeSupported !== "function"
  ) {
    return undefined;
  }
  return AUDIO_RECORDER_MIME_TYPES.find((type) =>
    MediaRecorder.isTypeSupported(type),
  );
}

// Per-card-type color tokens. Full class names — keep them inline so Tailwind
// doesn't tree-shake them at build time.
const CARD_STYLES: Record<
  SuggestionCard["type"],
  { accent: string; badge: string; label: string }
> = {
  analogy: {
    accent: "before:bg-amber-400/70",
    badge: "bg-amber-400/10 text-amber-300 border-amber-400/30",
    label: "Analogy",
  },
  example: {
    accent: "before:bg-emerald-400/70",
    badge: "bg-emerald-400/10 text-emerald-300 border-emerald-400/30",
    label: "Example",
  },
  probing_question: {
    accent: "before:bg-violet-400/70",
    badge: "bg-violet-400/10 text-violet-300 border-violet-400/30",
    label: "Probing question",
  },
  simulation_prompt: {
    accent: "before:bg-sky-400/70",
    badge: "bg-sky-400/10 text-sky-300 border-sky-400/30",
    label: "Simulation prompt",
  },
  visualization_html: {
    accent: "before:bg-fuchsia-400/70",
    badge: "bg-fuchsia-400/10 text-fuchsia-300 border-fuchsia-400/30",
    label: "Visualization",
  },
};

const CARD_ACTIONS: Record<SuggestionCard["type"], string> = {
  analogy: "Say this next",
  example: "Walk through this",
  probing_question: "Ask this",
  simulation_prompt: "Generate this",
  visualization_html: "Show this",
};

const LESSON_MODES = [
  {
    id: "General tutoring",
    label: "General",
    hint: "Balanced live coaching for any 1-on-1 lesson.",
  },
  {
    id: "Math concept repair",
    label: "Math",
    hint: "Worked examples, misconceptions, and visual intuition.",
  },
  {
    id: "Coding tutor",
    label: "Coding",
    hint: "Debugging prompts, examples, and mental models.",
  },
  {
    id: "Language practice",
    label: "Language",
    hint: "Speaking practice, correction, and confidence-building.",
  },
  {
    id: "Exam prep",
    label: "Exam prep",
    hint: "Retrieval practice, timing, and common traps.",
  },
] as const;

export default function Page() {
  const [meta, setMeta] = useState<SessionMeta>({
    lessonMode: "General tutoring",
    subject: "",
    topic: "",
    gradeLevel: "",
    studentNotes: "",
  });

  const [llm, setLlm] = useState<LLMConfig>({
    presetId: "anthropic",
    apiKey: "",
    model: "claude-opus-4-7",
    baseURL: "",
  });
  const [deepgramKey, setDeepgramKey] = useState<string>("");
  const [llmCheck, setLlmCheck] = useState<CheckStatus>("idle");
  const [deepgramCheck, setDeepgramCheck] = useState<CheckStatus>("idle");
  const [setupOpen, setSetupOpen] = useState(true);
  const [hydrated, setHydrated] = useState(false);
  const deepgramKeyRef = useRef<string>("");
  const llmRef = useRef<LLMConfig>(llm);

  // Hydrate from localStorage on mount.
  useEffect(() => {
    try {
      const storedLlm = localStorage.getItem(LLM_STORAGE_KEY);
      const storedDg = localStorage.getItem(DG_STORAGE_KEY);
      let llmKeyPresent = false;
      let dgKeyPresent = false;
      if (storedLlm) {
        const parsed = JSON.parse(storedLlm) as LLMConfig;
        const normalized = {
          ...parsed,
          apiKey: cleanSecret(parsed.apiKey ?? ""),
        };
        setLlm(normalized);
        llmKeyPresent = !!normalized.apiKey;
      }
      if (storedDg) {
        const normalized = cleanSecret(storedDg);
        setDeepgramKey(normalized);
        dgKeyPresent = !!normalized;
      }
      // Only auto-close Setup if BOTH keys are present.
      // Otherwise the user can't reach the missing field.
      if (llmKeyPresent && dgKeyPresent) setSetupOpen(false);
    } catch {
      // ignore
    }
    setHydrated(true);
  }, []);

  // Persist on change.
  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(
        LLM_STORAGE_KEY,
        JSON.stringify({ ...llm, apiKey: cleanSecret(llm.apiKey) }),
      );
    } catch {
      // ignore
    }
    llmRef.current = { ...llm, apiKey: cleanSecret(llm.apiKey) };
  }, [llm, hydrated]);
  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(DG_STORAGE_KEY, cleanSecret(deepgramKey));
    } catch {
      // ignore
    }
    deepgramKeyRef.current = cleanSecret(deepgramKey);
  }, [deepgramKey, hydrated]);

  const [micStatus, setMicStatus] = useState<Status>("idle");
  const [screenStatus, setScreenStatus] = useState<Status>("idle");
  const [screenAudioReady, setScreenAudioReady] = useState(false);
  const [autoSuggest, setAutoSuggest] = useState(false);

  const [transcript, setTranscript] = useState<TranscriptTurn[]>([]);
  const [latestScreenshot, setLatestScreenshot] = useState<string | null>(null);
  const [cards, setCards] = useState<SuggestionCard[]>([]);
  const [stuckOn, setStuckOn] = useState<string | null>(null);
  const [isSuggesting, setIsSuggesting] = useState(false);
  const [lastError, setLastError] = useState<string | null>(null);
  const [lastUsage, setLastUsage] = useState<UsageInfo | null>(null);
  const [openVizIdx, setOpenVizIdx] = useState<number | null>(null);

  // Floating overlay (Document Picture-in-Picture). A real always-on-top OS
  // window that mirrors the live suggestion cards so they hover over the
  // whiteboard while the tutor teaches. Chrome/Edge only.
  const [pipWindow, setPipWindow] = useState<Window | null>(null);
  const pipWindowRef = useRef<Window | null>(null);

  // Live activity log — every async step pushes here so the user can see
  // what's actually happening in the background.
  const [log, setLog] = useState<LogEvent[]>([]);
  const logIdRef = useRef(0);
  const pushLog = useCallback(
    (kind: LogEvent["kind"], message: string) => {
      setLog((prev) => {
        const next = [
          ...prev,
          { id: ++logIdRef.current, t: Date.now(), kind, message },
        ];
        return next.slice(-80);
      });
      const tag = kind === "ok" ? "✓" : kind === "warn" ? "!" : kind === "error" ? "✗" : "·";
      // Also surface to devtools console for power users.
      // eslint-disable-next-line no-console
      console.log(`[copilot ${tag}]`, message);
    },
    [],
  );

  const micStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const micWsRef = useRef<WebSocket | null>(null);
  const screenWsRef = useRef<WebSocket | null>(null);
  const micRecorderRef = useRef<MediaRecorder | null>(null);
  const screenRecorderRef = useRef<MediaRecorder | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const transcriptRef = useRef<TranscriptTurn[]>([]);
  const metaRef = useRef<SessionMeta>(meta);
  const latestScreenshotRef = useRef<string | null>(null);
  const screenshotIntervalRef = useRef<number | null>(null);
  const suggestIntervalRef = useRef<number | null>(null);
  const transcriptScrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    transcriptRef.current = transcript;
  }, [transcript]);
  useEffect(() => {
    metaRef.current = meta;
  }, [meta]);
  useEffect(() => {
    latestScreenshotRef.current = latestScreenshot;
  }, [latestScreenshot]);

  // Keep the transcript pinned to the bottom as new lines arrive.
  useEffect(() => {
    const el = transcriptScrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [transcript]);

  const appendTurn = useCallback(
    (turn: TranscriptTurn) => {
      setTranscript((prev) => {
        const cutoff = Date.now() - TRANSCRIPT_WINDOW_MS;
        // Log only the first transcript chunk per session to avoid spam.
        if (prev.length === 0) {
          pushLog("ok", `First transcript chunk from ${turn.speaker}.`);
        }
        return [...prev, turn].filter((t) => t.startedAt >= cutoff);
      });
    },
    [pushLog],
  );

  const connectDeepgram = useCallback(
    async (stream: MediaStream, speaker: Speaker) => {
      pushLog("info", `Preparing Deepgram credentials for ${speaker} stream…`);
      const userKey = cleanSecret(deepgramKeyRef.current);
      const tokenRes = await fetch("/api/deepgram-token", {
        headers: userKey
          ? { "x-deepgram-key": userKey }
          : {},
      });
      if (!tokenRes.ok) {
        const body = (await tokenRes.json().catch(() => ({}))) as {
          error?: string;
        };
        const msg = body.error ?? `Token endpoint ${tokenRes.status}`;
        pushLog("error", `Deepgram token failed: ${msg}`);
        throw new Error(msg);
      }
      const { key, source } = (await tokenRes.json()) as {
        key: string;
        source?: "user" | "ephemeral";
      };
      const authKey = cleanSecret(key);
      if (!authKey) {
        throw new Error("Deepgram token endpoint returned an empty key.");
      }
      pushLog(
        "ok",
        source === "user"
          ? `Using your Deepgram key for ${speaker}.`
          : `Deepgram token minted for ${speaker}.`,
      );

      const params = new URLSearchParams({
        model: "nova-2",
        smart_format: "true",
        punctuate: "true",
        interim_results: "false",
        endpointing: "300",
        utterance_end_ms: "1000",
      });
      const url = `wss://api.deepgram.com/v1/listen?${params}`;
      const audioTracks = stream.getAudioTracks();
      if (audioTracks.length === 0) {
        const msg = `${speaker} stream has no audio track. Re-share and enable tab audio.`;
        pushLog("warn", msg);
        throw new Error(msg);
      }

      const ws = new WebSocket(url, ["token", authKey]);
      if (speaker === "tutor") micWsRef.current = ws;
      else screenWsRef.current = ws;

      await new Promise<void>((resolve, reject) => {
        let settled = false;
        let opened = false;
        const openTimeout = window.setTimeout(() => {
          if (settled) return;
          settled = true;
          ws.close();
          reject(new Error("Deepgram WebSocket timed out before opening."));
        }, 10_000);

        const failBeforeOpen = (message: string) => {
          if (settled) return;
          settled = true;
          window.clearTimeout(openTimeout);
          reject(new Error(message));
        };

        ws.onopen = () => {
          try {
            opened = true;
            const audioStream = new MediaStream(audioTracks);
            const mimeType = getSupportedAudioMimeType();
            const recorder = mimeType
              ? new MediaRecorder(audioStream, { mimeType })
              : new MediaRecorder(audioStream);
            recorder.ondataavailable = (event) => {
              if (event.data.size > 0 && ws.readyState === WebSocket.OPEN) {
                ws.send(event.data);
              }
            };
            recorder.onerror = () => {
              const msg = `Audio recorder error on ${speaker} stream. Try restarting capture.`;
              setLastError(msg);
              pushLog("error", msg);
              if (speaker === "tutor") setMicStatus("error");
              else {
                setScreenAudioReady(false);
                setScreenStatus("error");
              }
            };
            recorder.start(250);
            if (speaker === "tutor") micRecorderRef.current = recorder;
            else screenRecorderRef.current = recorder;
            window.clearTimeout(openTimeout);
            settled = true;
            pushLog(
              "ok",
              `Deepgram WebSocket open for ${speaker} (${mimeType ?? "default recorder"}).`,
            );
            resolve();
          } catch (error) {
            const msg =
              error instanceof Error
                ? error.message
                : "Could not start browser audio recorder.";
            ws.close();
            failBeforeOpen(msg);
          }
        };

        ws.onmessage = (event) => {
          try {
            const msg = JSON.parse(event.data as string) as {
              channel?: {
                alternatives?: { transcript?: string }[];
              };
              is_final?: boolean;
              start?: number;
            };
            const text = msg.channel?.alternatives?.[0]?.transcript?.trim();
            if (msg.is_final && text) {
              appendTurn({
                speaker,
                text,
                startedAt: Date.now(),
              });
              if (speaker === "student") setScreenAudioReady(true);
            }
          } catch {
            // ignore non-JSON keepalives
          }
        };

        ws.onerror = (event) => {
          console.error(`Deepgram ${speaker} error`, event);
          const msg = `Deepgram WebSocket error on ${speaker} stream. Check your Deepgram key and free credit balance.`;
          setLastError(msg);
          pushLog("error", msg);
          if (!opened) {
            failBeforeOpen(msg);
          } else if (speaker === "tutor") {
            setMicStatus("error");
          } else {
            setScreenAudioReady(false);
            setScreenStatus("error");
          }
        };

        ws.onclose = (ev) => {
          if (!opened && !settled) {
            failBeforeOpen(
              ev.reason ||
                `Deepgram closed before the stream opened (code ${ev.code}).`,
            );
            return;
          }
          if (ev.code !== 1000 && ev.code !== 1005) {
            pushLog(
              "warn",
              `Deepgram ${speaker} socket closed (code ${ev.code}${ev.reason ? `: ${ev.reason}` : ""}).`,
            );
            if (speaker === "tutor") setMicStatus("error");
            else {
              setScreenAudioReady(false);
              setScreenStatus("error");
            }
          }
        };
      });

      return ws;
    },
    [appendTurn, pushLog],
  );

  const startMic = useCallback(async () => {
    if (micStatus === "live" || micStatus === "starting") return;
    if (!deepgramKeyRef.current) {
      const msg = "Deepgram key not set. Open Setup and paste your Deepgram API key.";
      setLastError(msg);
      pushLog("error", `Cannot start mic — ${msg}`);
      setSetupOpen(true);
      setupCardRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    setMicStatus("starting");
    setLastError(null);
    pushLog("info", "Requesting microphone permission…");
    let stream: MediaStream | null = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
      });
      pushLog("ok", "Microphone permission granted.");
      micStreamRef.current = stream;
      await connectDeepgram(stream, "tutor");
      setMicStatus("live");
      pushLog("ok", "Tutor mic is live. Speak — transcript should appear within ~1s.");
    } catch (error) {
      stream?.getTracks().forEach((track) => track.stop());
      micRecorderRef.current?.stop();
      micWsRef.current?.close();
      micRecorderRef.current = null;
      micWsRef.current = null;
      micStreamRef.current = null;
      setMicStatus("error");
      const msg =
        error instanceof Error ? error.message : "Could not start mic";
      setLastError(msg);
      pushLog("error", `Start mic failed: ${msg}`);
    }
  }, [connectDeepgram, micStatus, pushLog]);

  const stopMic = useCallback(() => {
    const hadMicResources =
      micRecorderRef.current !== null ||
      micWsRef.current !== null ||
      micStreamRef.current !== null;
    micRecorderRef.current?.stop();
    micWsRef.current?.close();
    micStreamRef.current?.getTracks().forEach((t) => t.stop());
    micRecorderRef.current = null;
    micWsRef.current = null;
    micStreamRef.current = null;
    setMicStatus("idle");
    if (hadMicResources) pushLog("info", "Tutor mic stopped.");
  }, [pushLog]);

  const stopScreen = useCallback(() => {
    const hadScreenResources =
      screenRecorderRef.current !== null ||
      screenWsRef.current !== null ||
      screenStreamRef.current !== null;
    screenRecorderRef.current?.stop();
    screenWsRef.current?.close();
    screenStreamRef.current?.getTracks().forEach((t) => t.stop());
    screenRecorderRef.current = null;
    screenWsRef.current = null;
    screenStreamRef.current = null;
    setScreenAudioReady(false);
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setScreenStatus("idle");
    setLatestScreenshot(null);
    if (hadScreenResources) pushLog("info", "Screen share stopped.");
  }, [pushLog]);

  const startScreen = useCallback(async () => {
    if (screenStatus === "live" || screenStatus === "starting") return;
    if (!deepgramKeyRef.current) {
      const msg = "Deepgram key not set. Open Setup and paste your Deepgram API key.";
      setLastError(msg);
      pushLog("error", `Cannot start screen capture — ${msg}`);
      setSetupOpen(true);
      setupCardRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    setScreenStatus("starting");
    setScreenAudioReady(false);
    setLastError(null);
    pushLog("info", "Requesting screen share — pick a tab and check 'Share tab audio'.");
    let stream: MediaStream | null = null;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: true,
      });
      pushLog(
        stream.getAudioTracks().length > 0 ? "ok" : "warn",
        stream.getAudioTracks().length > 0
          ? "Screen share started with audio."
          : "Screen share started WITHOUT audio. Re-share and check 'Share tab audio' to hear the student.",
      );
      screenStreamRef.current = stream;

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => undefined);
      }

      stream.getVideoTracks()[0]?.addEventListener("ended", () => {
        stopScreen();
      });

      if (stream.getAudioTracks().length > 0) {
        await connectDeepgram(stream, "student");
        setScreenAudioReady(true);
      }
      setScreenStatus("live");
      pushLog(
        "ok",
        "Screen share is live. Screenshots will be captured every 15s.",
      );
    } catch (error) {
      stream?.getTracks().forEach((track) => track.stop());
      screenRecorderRef.current?.stop();
      screenWsRef.current?.close();
      screenRecorderRef.current = null;
      screenWsRef.current = null;
      screenStreamRef.current = null;
      setScreenAudioReady(false);
      setScreenStatus("error");
      const msg =
        error instanceof Error
          ? error.message
          : "Could not start screen share";
      setLastError(msg);
      pushLog("error", `Start screen failed: ${msg}`);
    }
  }, [connectDeepgram, screenStatus, stopScreen, pushLog]);

  // Periodic screenshot capture.
  useEffect(() => {
    if (screenStatus !== "live") {
      if (screenshotIntervalRef.current !== null) {
        window.clearInterval(screenshotIntervalRef.current);
        screenshotIntervalRef.current = null;
      }
      return;
    }
    const captureFrame = () => {
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (!video || !canvas || video.videoWidth === 0) return;
      const maxEdge = 1280;
      const scale = Math.min(
        1,
        maxEdge / Math.max(video.videoWidth, video.videoHeight),
      );
      canvas.width = Math.round(video.videoWidth * scale);
      canvas.height = Math.round(video.videoHeight * scale);
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL("image/png");
      const base64 = dataUrl.replace(/^data:image\/png;base64,/, "");
      setLatestScreenshot(base64);
    };
    captureFrame();
    screenshotIntervalRef.current = window.setInterval(
      captureFrame,
      SCREENSHOT_INTERVAL_MS,
    );
    return () => {
      if (screenshotIntervalRef.current !== null) {
        window.clearInterval(screenshotIntervalRef.current);
        screenshotIntervalRef.current = null;
      }
    };
  }, [screenStatus]);

  const requestSuggestions = useCallback(async (trigger: "manual" | "auto" = "manual") => {
    if (isSuggesting) return;

    if (!llmRef.current.apiKey || !llmRef.current.model) {
      const msg = "LLM not configured. Open Setup, pick a provider, and paste a key.";
      setLastError(msg);
      pushLog("error", `Cannot suggest — ${msg}`);
      setSetupOpen(true);
      setupCardRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }

    const nowForContext = Date.now();
    const recentForCheck = transcriptRef.current.filter(
      (t) => t.startedAt >= nowForContext - RECENT_TRANSCRIPT_MS,
    );
    if (
      trigger === "auto" &&
      recentForCheck.length === 0 &&
      !latestScreenshotRef.current
    ) {
      pushLog(
        "warn",
        "Auto-suggest skipped because there is no recent transcript or screenshot yet.",
      );
      return;
    }

    setIsSuggesting(true);
    setLastError(null);
    const startedAt = Date.now();
    try {
      const now = Date.now();
      const recent = transcriptRef.current.filter(
        (t) => t.startedAt >= now - RECENT_TRANSCRIPT_MS,
      );
      const older = transcriptRef.current.filter(
        (t) => t.startedAt < now - RECENT_TRANSCRIPT_MS,
      );
      const rollingSummary = older
        .slice(-40)
        .map((t) => `${t.speaker}: ${t.text}`)
        .join(" / ");

      pushLog(
        "info",
        `Suggest: ${llmRef.current.model} · ${recent.length} recent turns · ${latestScreenshotRef.current ? "with screenshot" : "no screenshot"}`,
      );

      const body: SuggestRequest = {
        meta: metaRef.current,
        rollingSummary,
        recentTranscript: recent,
        screenshotBase64: latestScreenshotRef.current,
        llm: llmRef.current,
      };

      const res = await fetch("/api/suggest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(errBody.error ?? `Suggest endpoint ${res.status}`);
      }
      const data = (await res.json()) as {
        result: SuggestionResponse;
        usage: UsageInfo;
      };
      setCards(data.result.cards);
      setStuckOn(data.result.stuck_on);
      setLastUsage(data.usage);
      setOpenVizIdx(null);
      const dt = ((Date.now() - startedAt) / 1000).toFixed(1);
      pushLog(
        "ok",
        `Suggest OK in ${dt}s — ${data.result.cards.length} card${data.result.cards.length === 1 ? "" : "s"}` +
          (data.usage.cache_read_input_tokens
            ? ` (cache hit: ${data.usage.cache_read_input_tokens} tokens)`
            : ""),
      );
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      setLastError(msg);
      pushLog("error", `Suggest failed: ${msg}`);
    } finally {
      setIsSuggesting(false);
    }
  }, [isSuggesting, pushLog]);

  const closeFloating = useCallback(() => {
    pipWindowRef.current?.close();
    pipWindowRef.current = null;
    setPipWindow(null);
  }, []);

  const openFloating = useCallback(async () => {
    if (pipWindowRef.current) {
      // Already open — bring it back / toggle off.
      closeFloating();
      return;
    }
    const pipApi = window.documentPictureInPicture;
    if (!pipApi) {
      const msg =
        "Floating overlay needs Chrome or Edge (latest). Your browser doesn't support it yet.";
      setLastError(msg);
      pushLog("error", msg);
      return;
    }
    try {
      pushLog("info", "Opening floating overlay…");
      const win = await pipApi.requestWindow({ width: 380, height: 560 });
      // Document PiP windows start blank — copy the app's stylesheets in so the
      // glass UI renders identically inside the floating window.
      document
        .querySelectorAll('link[rel="stylesheet"], style')
        .forEach((node) => {
          win.document.head.appendChild(node.cloneNode(true));
        });
      const base = win.document.createElement("style");
      base.textContent =
        "html,body{margin:0;height:100%;background:#0a0a0b;color-scheme:dark;overflow:hidden}";
      win.document.head.appendChild(base);
      win.document.title = "Tutor Co-Pilot — overlay";
      win.addEventListener("pagehide", () => {
        pipWindowRef.current = null;
        setPipWindow(null);
        pushLog("info", "Floating overlay closed.");
      });
      pipWindowRef.current = win;
      setPipWindow(win);
      pushLog(
        "ok",
        "Floating overlay open. Drag it over your whiteboard — it stays on top.",
      );
    } catch (error) {
      const msg =
        error instanceof Error ? error.message : "Could not open overlay.";
      setLastError(msg);
      pushLog("error", `Floating overlay failed: ${msg}`);
    }
  }, [closeFloating, pushLog]);

  const loadDemoLesson = useCallback(() => {
    const now = Date.now();
    const demoTranscript: TranscriptTurn[] = [
      {
        speaker: "student",
        text: "I keep moving the number to the other side, but I do not know why the sign changes.",
        startedAt: now - 42_000,
      },
      {
        speaker: "tutor",
        text: "Good catch. Think of the equation like a balance scale: whatever we do to one side, we do to the other.",
        startedAt: now - 28_000,
      },
      {
        speaker: "student",
        text: "So subtracting 3 from both sides is what makes the plus 3 disappear?",
        startedAt: now - 12_000,
      },
    ];
    const demoCards: SuggestionCard[] = [
      {
        type: "analogy",
        title: "Balance Scale",
        content:
          "Say: \"The sign is not magically changing. We are doing the opposite operation to keep the scale balanced. If +3 is sitting with x, subtract 3 from both pans.\"",
        reason:
          "The student asked why the sign changes when moving a number across the equals sign.",
        html: null,
      },
      {
        type: "probing_question",
        title: "Reverse Check",
        content:
          "Ask: \"If x + 3 = 10, what could we do to both sides so x is alone, and how can we check the answer by plugging it back in?\"",
        reason:
          "They correctly noticed subtracting 3 makes +3 disappear, so the next step is checking the operation.",
        html: null,
      },
      {
        type: "visualization_html",
        title: "Equation Balance",
        content:
          "Paste this mini visual to show that subtracting the same amount from both sides keeps equality true.",
        reason:
          "The tutor introduced a balance-scale analogy in the last turn.",
        html: `<div style="font-family:sans-serif;text-align:center;padding:18px;background:#111;color:white">
  <h3>Equation Balance</h3>
  <div style="display:flex;gap:18px;justify-content:center;align-items:end">
    <div style="border-bottom:6px solid #fbbf24;padding:18px">x + 3</div>
    <div style="font-size:32px">=</div>
    <div style="border-bottom:6px solid #fbbf24;padding:18px">10</div>
  </div>
  <p>Subtract 3 from both sides</p>
  <strong>x = 7</strong>
</div>`,
      },
    ];

    setMeta({
      lessonMode: "Math concept repair",
      subject: "Algebra",
      topic: "Solving one-step equations",
      gradeLevel: "8th grade",
      studentNotes: "Student understands arithmetic but wants to know why equation moves are allowed.",
    });
    setTranscript(demoTranscript);
    setCards(demoCards);
    setStuckOn("why inverse operations keep equations balanced");
    setLastUsage(null);
    setLastError(null);
    setSetupOpen(false);
    setOpenVizIdx(null);
    pushLog("ok", "Loaded demo lesson with sample transcript and suggestions.");
  }, [pushLog]);

  const testDeepgramKey = useCallback(async () => {
    const key = deepgramKeyRef.current.trim();
    if (!key) {
      const msg = "Paste a Deepgram key before testing.";
      setLastError(msg);
      setDeepgramCheck("error");
      pushLog("error", msg);
      return;
    }

    setDeepgramCheck("checking");
    setLastError(null);
    pushLog("info", "Testing Deepgram WebSocket credentials...");
    try {
      await new Promise<void>((resolve, reject) => {
        let settled = false;
        let opened = false;
        const params = new URLSearchParams({
          model: "nova-2",
          smart_format: "true",
        });
        const ws = new WebSocket(
          `wss://api.deepgram.com/v1/listen?${params}`,
          ["token", key],
        );
        const finish = (error?: Error) => {
          if (settled) return;
          settled = true;
          window.clearTimeout(timeout);
          ws.onopen = null;
          ws.onerror = null;
          ws.onclose = null;
          if (ws.readyState === WebSocket.OPEN) ws.close(1000);
          if (error) reject(error);
          else resolve();
        };
        const timeout = window.setTimeout(() => {
          finish(new Error("Deepgram test timed out. Check the key and network."));
        }, 8_000);
        ws.onopen = () => {
          opened = true;
          finish();
        };
        ws.onerror = () => {
          if (!opened) {
            finish(
              new Error(
                "Deepgram rejected this key or the browser could not open the stream.",
              ),
            );
          }
        };
        ws.onclose = (event) => {
          if (!opened) {
            finish(
              new Error(
                event.reason ||
                  `Deepgram closed before the stream opened (code ${event.code}).`,
              ),
            );
          }
        };
      });
      setDeepgramCheck("ok");
      pushLog("ok", "Deepgram key can open a transcription stream.");
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      setDeepgramCheck("error");
      setLastError(msg);
      pushLog("error", `Deepgram test failed: ${msg}`);
    }
  }, [pushLog]);

  const testLlmKey = useCallback(async () => {
    const currentLlm = llmRef.current;
    if (!currentLlm.apiKey || !currentLlm.model) {
      const msg = "Paste an LLM key and model before testing.";
      setLastError(msg);
      setLlmCheck("error");
      pushLog("error", msg);
      return;
    }

    setLlmCheck("checking");
    setLastError(null);
    pushLog("info", `Testing ${currentLlm.model} with a tiny sample lesson...`);
    try {
      const now = Date.now();
      const body: SuggestRequest = {
        meta: {
          lessonMode: "Math concept repair",
          subject: "Algebra",
          topic: "Solving one-step equations",
          gradeLevel: "8th grade",
          studentNotes: "Sample key test. Keep suggestions short.",
        },
        rollingSummary: "",
        recentTranscript: [
          {
            speaker: "student",
            text: "I understand the answer, but I do not understand why subtracting works.",
            startedAt: now - 8_000,
          },
        ],
        screenshotBase64: null,
        llm: currentLlm,
      };
      const res = await fetch("/api/suggest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(errBody.error ?? `LLM test endpoint ${res.status}`);
      }
      const data = (await res.json()) as {
        result: SuggestionResponse;
        usage: UsageInfo;
      };
      setCards(data.result.cards);
      setStuckOn(data.result.stuck_on);
      setLastUsage(data.usage);
      setOpenVizIdx(null);
      setLlmCheck("ok");
      pushLog("ok", `LLM key works. Generated ${data.result.cards.length} sample card${data.result.cards.length === 1 ? "" : "s"}.`);
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      setLlmCheck("error");
      setLastError(msg);
      pushLog("error", `LLM test failed: ${msg}`);
    }
  }, [pushLog]);

  useEffect(() => {
    if (!autoSuggest) {
      if (suggestIntervalRef.current !== null) {
        window.clearInterval(suggestIntervalRef.current);
        suggestIntervalRef.current = null;
      }
      return;
    }
    void requestSuggestions("auto");
    suggestIntervalRef.current = window.setInterval(() => {
      void requestSuggestions("auto");
    }, SUGGEST_INTERVAL_MS);
    return () => {
      if (suggestIntervalRef.current !== null) {
        window.clearInterval(suggestIntervalRef.current);
        suggestIntervalRef.current = null;
      }
    };
  }, [autoSuggest, requestSuggestions]);

  useEffect(() => {
    return () => {
      stopMic();
      stopScreen();
      pipWindowRef.current?.close();
    };
  }, [stopMic, stopScreen]);

  const [nativeReady, setNativeReady] = useState(false);
  const [nativePinned, setNativePinned] = useState(true);
  useEffect(() => {
    if (!isTauri()) return;
    setNativeReady(true);
    const unlisteners: Array<() => void> = [];
    let cancelled = false;

    void (async () => {
      const u1 = await onSuggestHotkey(() => void requestSuggestions());
      const u2 = await onHighlightHotkey(() => {
        console.log("[hotkey] toggle highlight region");
      });
      const u3 = await onAudioChunk((chunk) => {
        if (!cancelled) console.log("[audio]", chunk.speaker, chunk.data.length);
      });
      if (!cancelled) unlisteners.push(u1, u2, u3);
    })();

    return () => {
      cancelled = true;
      unlisteners.forEach((u) => u());
    };
  }, [requestSuggestions]);

  const toggleNativePin = useCallback(() => {
    const next = !nativePinned;
    setNativePinned(next);
    void setAlwaysOnTop(next)
      .then(() => {
        pushLog(
          "info",
          next
            ? "Overlay pinned above other windows."
            : "Overlay unpinned; it can sit behind other windows.",
        );
      })
      .catch((error) => {
        setNativePinned(!next);
        const msg =
          error instanceof Error ? error.message : "Could not change pin state";
        setLastError(msg);
        pushLog("error", `Pin toggle failed: ${msg}`);
      });
  }, [nativePinned, pushLog]);

  const recentVisible = useMemo(() => transcript.slice(-30), [transcript]);

  const activePreset = getPreset(llm.presetId);
  const setupReady = !!llm.apiKey && !!deepgramKey;
  const coachFirst = setupReady || cards.length > 0;
  const readySteps = [
    { label: "LLM key", done: !!llm.apiKey, check: llmCheck },
    { label: "Deepgram", done: !!deepgramKey, check: deepgramCheck },
    {
      label: "Audio live",
      done: micStatus === "live" || screenAudioReady,
      check: "idle" as CheckStatus,
    },
  ];

  // Ref on the Setup card so we can scroll it into view when keys are
  // missing (the left panel scrolls independently, so users were
  // landing below the Setup section without realizing it).
  const setupCardRef = useRef<HTMLDivElement | null>(null);
  const scrollSetupIntoView = useCallback(() => {
    setupCardRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  // On first paint, if keys are missing, scroll Setup to the top of the panel.
  useEffect(() => {
    if (!hydrated) return;
    if (!setupReady) {
      // Tiny delay so the panel layout is settled.
      const t = window.setTimeout(scrollSetupIntoView, 50);
      return () => window.clearTimeout(t);
    }
  }, [hydrated, setupReady, scrollSetupIntoView]);

  return (
    <div
      className={`relative min-h-screen overflow-hidden text-zinc-100 ${
        nativeReady
          ? "bg-transparent"
          : "bg-[radial-gradient(circle_at_12%_8%,rgba(251,191,36,0.18),transparent_28%),radial-gradient(circle_at_88%_18%,rgba(56,189,248,0.13),transparent_32%),linear-gradient(135deg,#050506_0%,#12100b_48%,#070b0d_100%)]"
      }`}
    >
      {!nativeReady && (
        <div
          className="pointer-events-none absolute inset-0 bg-[linear-gradient(rgba(255,255,255,0.035)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.025)_1px,transparent_1px)] bg-[size:44px_44px] opacity-40"
          aria-hidden
        />
      )}
      <div className={`relative mx-auto flex h-screen p-2 sm:p-3 ${nativeReady ? "max-w-none" : "max-w-[1180px]"}`}>
        <div className="flex min-h-0 w-full flex-col overflow-hidden rounded-[28px] border border-white/10 bg-zinc-950/55 shadow-[0_24px_90px_-28px_rgba(0,0,0,0.85),inset_0_1px_0_rgba(255,255,255,0.08)] backdrop-blur-2xl">
          {/* Top bar — drag region for the frameless Tauri window. */}
          <header
            data-tauri-drag-region
            className="flex h-11 shrink-0 select-none items-center justify-between border-b border-white/10 bg-white/[0.035] px-4 backdrop-blur-xl"
          >
        <div data-tauri-drag-region className="flex items-center gap-2">
          <span className="h-1.5 w-1.5 rounded-full bg-amber-400 shadow-[0_0_10px_rgba(251,191,36,0.6)]" />
          <span className="text-[13px] font-medium tracking-tight text-zinc-200">
            Tutor Co-Pilot
          </span>
          <span className="ml-2 hidden text-[10px] uppercase tracking-[0.18em] text-zinc-500 sm:inline">
            real-time tutor companion
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <a
            href="/coach"
            role="button"
            title="Open Coach Mode — engine-planned, machine-verified lessons"
            className="inline-flex items-center rounded-full border border-violet-400/30 bg-violet-500/10 px-2.5 py-0.5 text-[11px] font-medium text-violet-200 transition hover:bg-violet-500/20"
          >
            Coach Mode →
          </a>
          <div className="hidden items-center gap-1.5 min-[560px]:flex">
            <StatusPill label="mic" status={micStatus} />
            <StatusPill label="screen" status={screenStatus} />
          </div>
          {nativeReady && (
            <span
              title="Hotkeys: Cmd/Ctrl+Shift+Space = suggest, Cmd/Ctrl+Shift+H = highlight"
              className="hidden rounded-full border border-violet-400/30 bg-violet-500/10 px-2 py-0.5 text-[10px] font-medium text-violet-300 min-[560px]:inline-flex"
            >
              native
            </span>
          )}
          <span
            className="ml-1 hidden text-[10px] text-zinc-600 sm:inline"
            title={`Build label: ${BUILD_LABEL}. If you don't see the latest UI, hard-reload (Cmd/Ctrl+Shift+R)`}
          >
            v{BUILD_LABEL}
          </span>
          {nativeReady && (
            <div className="ml-1 flex items-center gap-1">
              <NativeChromeButton
                label={nativePinned ? "Unpin overlay" : "Pin overlay"}
                onClick={toggleNativePin}
              >
                {nativePinned ? "pin" : "float"}
              </NativeChromeButton>
              <NativeChromeButton
                label="Minimize window"
                onClick={() => void minimizeNativeWindow()}
              >
                min
              </NativeChromeButton>
              <NativeChromeButton
                label="Close window"
                danger
                onClick={() => void closeNativeWindow()}
              >
                x
              </NativeChromeButton>
            </div>
          )}
        </div>
          </header>

          {/* Body */}
          <main className="grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-y-auto p-3 lg:grid-cols-12 lg:overflow-hidden">
        {/* LEFT: setup + session + capture */}
        <section className={`flex min-w-0 flex-col gap-3 rounded-2xl border border-white/10 bg-white/[0.045] p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] backdrop-blur-xl lg:order-none lg:col-span-3 lg:overflow-y-auto ${coachFirst ? "order-3" : "order-1"}`}>
          {/* SETUP — locked open until both keys are set, so the user can
              never accidentally hide the field they still need to fill in.
              Note: NO overflow-hidden here — that was clipping the form. */}
          <div
            ref={setupCardRef}
            className="rounded-xl border border-white/5 bg-white/[0.02]"
          >
            <button
              type="button"
              onClick={() => {
                // Only allow collapsing when both keys are entered.
                if (setupReady) setSetupOpen((v) => !v);
              }}
              disabled={!setupReady}
              title={
                setupReady
                  ? undefined
                  : "Setup stays open until you've added both API keys"
              }
              className={`flex w-full items-center justify-between px-3 py-2.5 text-left ${
                setupReady ? "cursor-pointer" : "cursor-default"
              }`}
            >
              <span className="flex items-center gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
                  Setup
                </span>
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider ${
                    setupReady
                      ? "bg-emerald-400/10 text-emerald-300"
                      : "bg-amber-400/10 text-amber-300"
                  }`}
                >
                  {setupReady ? "ready" : "needs keys"}
                </span>
              </span>
              {setupReady ? (
                <Chevron open={setupOpen} />
              ) : (
                <span
                  className="text-[10px] text-amber-300/70"
                  title="Locked open until both keys are entered"
                >
                  🔒
                </span>
              )}
            </button>
            {/* Closed summary — only when actually collapsed AND ready. */}
            {!setupOpen && setupReady && (
              <div className="border-t border-white/5 px-3 py-2 text-[11px] text-zinc-400">
                {activePreset?.label ?? llm.presetId} ·{" "}
                <span className="text-zinc-300">
                  {llm.model || "(no model)"}
                </span>
                {deepgramKey && <span className="ml-1">· Deepgram ✓</span>}
              </div>
            )}
            {/* Form — open if user opened it, OR force open while keys missing. */}
            {(setupOpen || !setupReady) && (
              <div className="border-t border-white/5 px-3 py-3">
                {/* Loud guidance banner when keys are missing — makes it
                    obvious that the form is rendering and where to look. */}
                {!setupReady && (
                  <div className="mb-3 rounded-lg border-2 border-dashed border-amber-400/50 bg-amber-400/10 px-3 py-2.5 text-center">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-200">
                      ↓ Paste your two API keys below ↓
                    </p>
                    <p className="mt-1 text-[10px] leading-snug text-amber-300/80">
                      Provider key (step 2) + Deepgram key (step 3) — both
                      required. Free signups: ai.google.dev · deepgram.com
                    </p>
                    <button
                      type="button"
                      onClick={loadDemoLesson}
                      className="mt-2 rounded-md border border-amber-300/40 bg-amber-300/10 px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-amber-100 transition hover:bg-amber-300/20"
                    >
                      Try demo without keys
                    </button>
                  </div>
                )}

                {/* === STEP 1: PROVIDER === */}
                <div className="mb-3">
                  <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-zinc-400">
                    <span className="text-zinc-600">1.</span> Provider
                  </label>
                  <select
                    className="w-full appearance-none rounded-lg border border-white/10 bg-zinc-900/60 px-3 py-2 text-sm text-zinc-100 outline-none focus:border-amber-400/60 focus:bg-zinc-900"
                    value={llm.presetId}
                    onChange={(e) => {
                      const preset = getPreset(e.target.value);
                      setLlm({
                        presetId: e.target.value,
                        apiKey: llm.apiKey,
                        model: preset?.defaultModel ?? "",
                        baseURL: preset?.baseURL ?? "",
                      });
                      setLlmCheck("idle");
                    }}
                  >
                    {PRESETS.map((p) => (
                      <option key={p.id} value={p.id} className="bg-zinc-900">
                        {p.label}
                      </option>
                    ))}
                  </select>
                </div>

                {/* === STEP 2: LLM API KEY === */}
                <div
                  className={`mb-3 rounded-lg border p-3 ${
                    llm.apiKey
                      ? "border-emerald-400/30 bg-emerald-400/[0.04]"
                      : "border-amber-400/30 bg-amber-400/[0.05]"
                  }`}
                >
                  <div className="mb-1 flex items-center justify-between">
                    <label
                      htmlFor="llm-api-key"
                      className="text-[10px] font-medium uppercase tracking-wider text-zinc-200"
                    >
                      <span className="text-zinc-500">2.</span>{" "}
                      {getPreset(llm.presetId)?.label ?? "Provider"} API key
                    </label>
                    <span
                      className={`text-[10px] font-semibold ${
                        llm.apiKey ? "text-emerald-300" : "text-amber-300"
                      }`}
                    >
                      {llm.apiKey ? "✓ set" : "required"}
                    </span>
                  </div>
                  <input
                    id="llm-api-key"
                    type="password"
                    className="w-full rounded-md border border-white/10 bg-zinc-900/80 px-3 py-2 text-sm text-zinc-100 outline-none focus:border-amber-400/70 focus:bg-zinc-900"
                    placeholder={getPreset(llm.presetId)?.keyHint}
                    value={llm.apiKey}
                    onChange={(e) => {
                      setLlm({ ...llm, apiKey: cleanSecret(e.target.value) });
                      setLlmCheck("idle");
                    }}
                  />
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                    <p className="max-w-[24ch] text-[10px] leading-snug text-zinc-400">
                      Used by the co-pilot to generate suggestions.
                    </p>
                    <CheckButton
                      status={llmCheck}
                      idleLabel="Test LLM"
                      onClick={() => void testLlmKey()}
                    />
                  </div>
                </div>

                {/* === STEP 3: DEEPGRAM KEY === */}
                <div
                  className={`mb-3 rounded-lg border p-3 ${
                    deepgramKey
                      ? "border-emerald-400/30 bg-emerald-400/[0.04]"
                      : "border-amber-400/30 bg-amber-400/[0.05]"
                  }`}
                >
                  <div className="mb-1 flex items-center justify-between">
                    <label
                      htmlFor="dg-api-key"
                      className="text-[10px] font-medium uppercase tracking-wider text-zinc-200"
                    >
                      <span className="text-zinc-500">3.</span> Deepgram key
                    </label>
                    <span
                      className={`text-[10px] font-semibold ${
                        deepgramKey ? "text-emerald-300" : "text-amber-300"
                      }`}
                    >
                      {deepgramKey ? "✓ set" : "required"}
                    </span>
                  </div>
                  <input
                    id="dg-api-key"
                    type="password"
                    className="w-full rounded-md border border-white/10 bg-zinc-900/80 px-3 py-2 text-sm text-zinc-100 outline-none focus:border-amber-400/70 focus:bg-zinc-900"
                    placeholder="Your Deepgram API key"
                    value={deepgramKey}
                    onChange={(e) => {
                      setDeepgramKey(cleanSecret(e.target.value));
                      setDeepgramCheck("idle");
                    }}
                  />
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                    <p className="max-w-[24ch] text-[10px] leading-snug text-zinc-400">
                      Speech-to-text key from{" "}
                      <a
                        href="https://console.deepgram.com/signup"
                        target="_blank"
                        rel="noreferrer"
                        className="underline hover:text-zinc-200"
                      >
                        deepgram.com
                      </a>
                      .
                    </p>
                    <CheckButton
                      status={deepgramCheck}
                      idleLabel="Test Deepgram"
                      onClick={() => void testDeepgramKey()}
                    />
                  </div>
                </div>

                {/* === MODEL (always visible, simple) === */}
                <div className="mb-3">
                  <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-zinc-400">
                    Model
                  </label>
                  <input
                    className="w-full rounded-md border border-white/10 bg-zinc-900/60 px-3 py-2 text-sm text-zinc-100 outline-none focus:border-amber-400/40 focus:bg-zinc-900"
                    placeholder={getPreset(llm.presetId)?.modelHint}
                    value={llm.model}
                    onChange={(e) => {
                      setLlm({ ...llm, model: e.target.value });
                      setLlmCheck("idle");
                    }}
                  />
                  <p className="mt-1 text-[10px] text-zinc-500">
                    {getPreset(llm.presetId)?.modelHint}
                  </p>
                </div>

                {/* Base URL — only for custom */}
                {llm.presetId === "custom" && (
                  <div className="mb-3">
                    <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-zinc-400">
                      Base URL
                    </label>
                    <input
                      className="w-full rounded-md border border-white/10 bg-zinc-900/60 px-3 py-2 text-sm text-zinc-100 outline-none focus:border-amber-400/40 focus:bg-zinc-900"
                      placeholder="https://your-endpoint/v1"
                      value={llm.baseURL ?? ""}
                      onChange={(e) => {
                        setLlm({ ...llm, baseURL: e.target.value });
                        setLlmCheck("idle");
                      }}
                    />
                  </div>
                )}

                {!getPreset(llm.presetId)?.supportsVision && (
                  <p className="mb-2 rounded-md border border-amber-400/20 bg-amber-400/5 px-2.5 py-1.5 text-[10px] leading-relaxed text-amber-300/90">
                    This model has no vision — screenshots will be skipped on
                    each suggest.
                  </p>
                )}

                <p className="text-[10px] leading-relaxed text-zinc-500">
                  Keys are saved in this browser's localStorage and sent only
                  to this app's API routes when calling Deepgram and your LLM.
                </p>
              </div>
            )}
          </div>

          {/* READY CHECKLIST */}
          <div className="rounded-xl border border-white/10 bg-zinc-950/35 p-3">
            <div className="mb-2 flex items-center justify-between">
              <SectionLabel>Ready to teach</SectionLabel>
              <span className="rounded-full bg-white/[0.06] px-2 py-0.5 text-[10px] text-zinc-400">
                {readySteps.filter((step) => step.done).length}/{readySteps.length}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {readySteps.map((step) => (
                <div
                  key={step.label}
                  className={`rounded-lg border px-2 py-2 text-center ${
                    step.done
                      ? "border-emerald-400/25 bg-emerald-400/10 text-emerald-200"
                      : step.check === "error"
                        ? "border-rose-400/25 bg-rose-400/10 text-rose-200"
                        : "border-white/10 bg-white/[0.03] text-zinc-400"
                  }`}
                >
                  <div className="text-[13px]">{step.done ? "✓" : step.check === "error" ? "!" : "·"}</div>
                  <div className="text-[9px] font-semibold uppercase tracking-wider">
                    {step.label}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* SESSION META */}
          <div className="space-y-2.5">
            <SectionLabel>This lesson</SectionLabel>
            <div className="grid grid-cols-2 gap-1.5">
              {LESSON_MODES.map((mode) => (
                <button
                  key={mode.id}
                  type="button"
                  onClick={() =>
                    setMeta({ ...meta, lessonMode: mode.id })
                  }
                  title={mode.hint}
                  className={`rounded-lg border px-2 py-1.5 text-left text-[10px] font-semibold uppercase tracking-wider transition ${
                    meta.lessonMode === mode.id
                      ? "border-amber-300/50 bg-amber-300/15 text-amber-100"
                      : "border-white/10 bg-white/[0.025] text-zinc-400 hover:bg-white/[0.05]"
                  }`}
                >
                  {mode.label}
                </button>
              ))}
            </div>
            <p className="text-[10px] leading-snug text-zinc-500">
              {LESSON_MODES.find((mode) => mode.id === meta.lessonMode)?.hint}
            </p>
            <Field label="Subject">
              <input
                className="w-full rounded-lg border border-white/10 bg-zinc-900/60 px-3 py-1.5 text-sm outline-none transition focus:border-amber-400/40 focus:bg-zinc-900"
                placeholder="e.g. Algebra"
                value={meta.subject}
                onChange={(e) =>
                  setMeta({ ...meta, subject: e.target.value })
                }
              />
            </Field>
            <Field label="Topic">
              <input
                className="w-full rounded-lg border border-white/10 bg-zinc-900/60 px-3 py-1.5 text-sm outline-none transition focus:border-amber-400/40 focus:bg-zinc-900"
                placeholder="e.g. Quadratic functions"
                value={meta.topic}
                onChange={(e) => setMeta({ ...meta, topic: e.target.value })}
              />
            </Field>
            <Field label="Grade level">
              <input
                className="w-full rounded-lg border border-white/10 bg-zinc-900/60 px-3 py-1.5 text-sm outline-none transition focus:border-amber-400/40 focus:bg-zinc-900"
                placeholder="e.g. 9th grade"
                value={meta.gradeLevel}
                onChange={(e) =>
                  setMeta({ ...meta, gradeLevel: e.target.value })
                }
              />
            </Field>
            <Field label="Notes on this student">
              <textarea
                className="h-20 w-full resize-none rounded-lg border border-white/10 bg-zinc-900/60 px-3 py-1.5 text-sm leading-relaxed outline-none transition focus:border-amber-400/40 focus:bg-zinc-900"
                placeholder="Interests, prior struggles, hooks"
                value={meta.studentNotes}
                onChange={(e) =>
                  setMeta({ ...meta, studentNotes: e.target.value })
                }
              />
            </Field>
          </div>

          {/* CAPTURE */}
          <div className="space-y-2">
            <SectionLabel>Capture</SectionLabel>
            <CaptureButton
              label="Tutor mic"
              status={micStatus}
              onStart={startMic}
              onStop={stopMic}
            />
            <CaptureButton
              label="Screen + student audio"
              status={screenStatus}
              onStart={startScreen}
              onStop={stopScreen}
            />
          </div>

          {/* SUGGEST */}
          <div className="space-y-2">
            <SectionLabel>Co-pilot</SectionLabel>
            <button
              onClick={() => void requestSuggestions()}
              disabled={isSuggesting}
              className="group relative w-full overflow-hidden rounded-xl bg-gradient-to-b from-amber-400 to-amber-500 px-3 py-2.5 text-sm font-semibold text-zinc-950 shadow-[0_8px_24px_-12px_rgba(251,191,36,0.5)] transition hover:from-amber-300 hover:to-amber-400 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <span className="relative flex items-center justify-center gap-2">
                {isSuggesting ? (
                  <>
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-zinc-950" />
                    <span>Thinking…</span>
                  </>
                ) : (
                  <>
                    <span>Suggest now</span>
                    {nativeReady && (
                      <span className="text-[10px] font-medium opacity-70">
                        ⌘⇧Space
                      </span>
                    )}
                  </>
                )}
              </span>
            </button>
            <button
              type="button"
              onClick={() => void openFloating()}
              title="Pop the live suggestion cards into a small always-on-top window you can drag over your whiteboard (Chrome / Edge)."
              className={`flex w-full items-center justify-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                pipWindow
                  ? "border-sky-400/40 bg-sky-400/15 text-sky-100 hover:bg-sky-400/20"
                  : "border-sky-400/30 bg-sky-500/10 text-sky-200 hover:bg-sky-500/20"
              }`}
            >
              <span aria-hidden>🪟</span>
              {pipWindow ? "Close floating overlay" : "Float over whiteboard"}
            </button>
            <button
              type="button"
              onClick={loadDemoLesson}
              className="w-full rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs font-medium text-zinc-300 transition hover:bg-white/[0.06]"
            >
              Load demo lesson
            </button>
            <Toggle
              checked={autoSuggest}
              onChange={setAutoSuggest}
              label="Auto-suggest every 30s"
            />
            <p className="text-[10px] text-zinc-500">
              via{" "}
              <span className="text-zinc-400">
                {activePreset?.label ?? llm.presetId}
              </span>{" "}
              · <span className="text-zinc-400">{llm.model || "—"}</span>
            </p>
          </div>

          {lastError && (
            <div className="space-y-1.5 rounded-lg border border-rose-400/20 bg-rose-500/5 px-3 py-2.5 text-[11px] leading-relaxed text-rose-300">
              <p>{lastError}</p>
              <div className="flex gap-2">
                <button
                  onClick={() => {
                    setSetupOpen(true);
      setupCardRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
                    scrollSetupIntoView();
                  }}
                  className="rounded border border-rose-400/30 bg-rose-400/10 px-2 py-0.5 text-[10px] font-medium text-rose-200 hover:bg-rose-400/20"
                >
                  Jump to Setup
                </button>
                <button
                  onClick={() => setLastError(null)}
                  className="rounded border border-white/10 px-2 py-0.5 text-[10px] font-medium text-zinc-400 hover:bg-white/5"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}
          {lastUsage && (
            <p className="text-[10px] text-zinc-500">
              <span className="text-zinc-400">{lastUsage.input_tokens}</span> in
              · <span className="text-zinc-400">{lastUsage.output_tokens}</span>{" "}
              out · cache{" "}
              <span className="text-emerald-400">
                {lastUsage.cache_read_input_tokens}
              </span>
              /
              <span className="text-zinc-400">
                {lastUsage.cache_creation_input_tokens}
              </span>
            </p>
          )}

          <ActivityLog events={log} onClear={() => setLog([])} />
        </section>

        {/* MIDDLE: live transcript */}
        <section className="order-2 flex min-h-[320px] min-w-0 flex-col overflow-hidden rounded-2xl border border-white/10 bg-white/[0.045] shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] backdrop-blur-xl lg:order-none lg:col-span-5 lg:min-h-0">
          <header className="flex items-center justify-between border-b border-white/5 px-5 py-3">
            <div className="flex items-center gap-2">
              <h2 className="text-[11px] font-semibold uppercase tracking-[0.18em] text-zinc-400">
                Live transcript
              </h2>
              {(micStatus === "live" || screenStatus === "live") && (
                <span className="flex items-center gap-1.5 text-[10px] text-emerald-400">
                  <span className="pulse-dot h-1.5 w-1.5 rounded-full bg-emerald-400" />
                  live
                </span>
              )}
            </div>
            {stuckOn && (
              <span className="rounded-full border border-amber-400/30 bg-amber-400/10 px-2.5 py-0.5 text-[11px] font-medium text-amber-300">
                stuck on: <span className="text-amber-200">{stuckOn}</span>
              </span>
            )}
          </header>
          <div
            ref={transcriptScrollRef}
            className="flex-1 space-y-3 overflow-y-auto px-5 py-4"
          >
            {recentVisible.length === 0 && (
              <EmptyState
                title="Waiting for audio"
                body="Start the tutor mic and screen share to begin transcribing the lesson. Lines appear here in real time."
              />
            )}
            {recentVisible.map((t, i) => (
              <TranscriptLine key={i} turn={t} />
            ))}
          </div>
        </section>

        {/* RIGHT: suggestion cards */}
        <section className={`flex min-h-[320px] min-w-0 flex-col overflow-hidden rounded-2xl border border-white/10 bg-white/[0.045] shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] backdrop-blur-xl lg:order-none lg:col-span-4 lg:min-h-0 ${coachFirst ? "order-1" : "order-3"}`}>
          <header className="flex items-center justify-between border-b border-white/5 px-5 py-3">
            <h2 className="text-[11px] font-semibold uppercase tracking-[0.18em] text-zinc-400">
              Suggestions
            </h2>
            <div className="flex items-center gap-2">
              {isSuggesting && (
                <span className="flex items-center gap-1.5 text-[10px] text-amber-300">
                  <span className="h-1.5 w-1.5 animate-ping rounded-full bg-amber-400" />
                  generating
                </span>
              )}
              <button
                type="button"
                onClick={() => void openFloating()}
                title="Float these cards over your whiteboard (Chrome / Edge)"
                className={`rounded-full border px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider transition ${
                  pipWindow
                    ? "border-sky-400/40 bg-sky-400/15 text-sky-100"
                    : "border-sky-400/30 bg-sky-500/10 text-sky-200 hover:bg-sky-500/20"
                }`}
              >
                {pipWindow ? "floating" : "🪟 float"}
              </button>
            </div>
          </header>
          <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
            {cards.length === 0 && (
              <EmptyState
                title="Nothing yet"
                body="Hit Suggest to get an analogy, a worked example, a probing question, and a visualization snippet tailored to the last 90 seconds."
              />
            )}
            {cards.map((card, idx) => (
              <CardArticle
                key={idx}
                card={card}
                idx={idx}
                openVizIdx={openVizIdx}
                setOpenVizIdx={setOpenVizIdx}
              />
            ))}
          </div>
        </section>
          </main>
        </div>
      </div>

      {/* Floating overlay — mirrors live cards into an always-on-top window. */}
      {pipWindow &&
        createPortal(
          <FloatingPanel
            cards={cards}
            stuckOn={stuckOn}
            isSuggesting={isSuggesting}
            autoSuggest={autoSuggest}
            openVizIdx={openVizIdx}
            setOpenVizIdx={setOpenVizIdx}
            onSuggest={() => void requestSuggestions()}
            onToggleAuto={setAutoSuggest}
            onClose={closeFloating}
          />,
          pipWindow.document.body,
        )}

      {/* Hidden video + canvas for screenshot capture */}
      <video ref={videoRef} className="hidden" muted playsInline />
      <canvas ref={canvasRef} className="hidden" />
    </div>
  );
}

// ───────────────────────── subcomponents ─────────────────────────

function CardArticle({
  card,
  idx,
  openVizIdx,
  setOpenVizIdx,
}: {
  card: SuggestionCard;
  idx: number;
  openVizIdx: number | null;
  setOpenVizIdx: (n: number | null) => void;
}) {
  const style = CARD_STYLES[card.type];
  return (
    <article
      className={`fade-up group relative overflow-hidden rounded-xl border border-white/5 bg-white/[0.02] p-3.5 transition hover:bg-white/[0.04] before:absolute before:inset-y-0 before:left-0 before:w-[2px] ${style.accent}`}
    >
      <div className="mb-1.5 flex items-center justify-between">
        <span
          className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${style.badge}`}
        >
          {style.label}
        </span>
      </div>
      <h3 className="text-[13px] font-semibold leading-snug text-zinc-100">
        {card.title}
      </h3>
      <p className="mt-1.5 whitespace-pre-wrap text-[13px] leading-relaxed text-zinc-300">
        <span className="mb-1 block text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-500">
          {CARD_ACTIONS[card.type]}
        </span>
        {card.content}
      </p>
      <p className="mt-2 border-l-2 border-zinc-700/60 pl-2 text-[11px] italic text-zinc-500">
        {card.reason}
      </p>
      {card.type === "visualization_html" && card.html && (
        <div className="mt-2.5">
          <button
            onClick={() => setOpenVizIdx(openVizIdx === idx ? null : idx)}
            className="rounded-md border border-white/10 bg-white/[0.03] px-2 py-1 text-[10px] font-medium text-zinc-300 transition hover:bg-white/[0.06]"
          >
            {openVizIdx === idx ? "Hide preview" : "Show preview"}
          </button>
          {openVizIdx === idx && (
            <iframe
              srcDoc={card.html}
              sandbox="allow-scripts"
              className="mt-2 h-64 w-full rounded-lg border border-white/10 bg-white"
            />
          )}
        </div>
      )}
      <div className="mt-2.5 flex gap-2 opacity-0 transition group-hover:opacity-100">
        <button
          className="rounded-md border border-white/10 bg-white/[0.03] px-2 py-1 text-[10px] font-medium text-zinc-300 transition hover:bg-white/[0.06]"
          onClick={() =>
            void navigator.clipboard.writeText(
              card.type === "visualization_html" && card.html
                ? card.html
                : card.content,
            )
          }
        >
          Copy
        </button>
      </div>
    </article>
  );
}

// The body rendered (via portal) inside the floating Document-PiP window.
// Mirrors the live cards and carries its own Suggest + auto controls so the
// tutor can drive the co-pilot without leaving the overlay.
function FloatingPanel({
  cards,
  stuckOn,
  isSuggesting,
  autoSuggest,
  openVizIdx,
  setOpenVizIdx,
  onSuggest,
  onToggleAuto,
  onClose,
}: {
  cards: SuggestionCard[];
  stuckOn: string | null;
  isSuggesting: boolean;
  autoSuggest: boolean;
  openVizIdx: number | null;
  setOpenVizIdx: (n: number | null) => void;
  onSuggest: () => void;
  onToggleAuto: (v: boolean) => void;
  onClose: () => void;
}) {
  return (
    <div className="flex h-screen flex-col bg-[radial-gradient(circle_at_20%_0%,rgba(251,191,36,0.12),transparent_40%),linear-gradient(160deg,#0a0a0b,#111014)] text-zinc-100">
      <header
        data-tauri-drag-region
        className="flex shrink-0 items-center justify-between gap-2 border-b border-white/10 bg-white/[0.04] px-3 py-2 backdrop-blur-xl"
      >
        <div className="flex items-center gap-1.5">
          <span className="h-1.5 w-1.5 rounded-full bg-amber-400 shadow-[0_0_10px_rgba(251,191,36,0.6)]" />
          <span className="text-[11px] font-semibold tracking-tight text-zinc-200">
            Co-Pilot
          </span>
          {isSuggesting && (
            <span className="ml-1 flex items-center gap-1 text-[9px] text-amber-300">
              <span className="h-1 w-1 animate-ping rounded-full bg-amber-400" />
              thinking
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          <button
            onClick={onSuggest}
            disabled={isSuggesting}
            className="rounded-md bg-gradient-to-b from-amber-400 to-amber-500 px-2.5 py-1 text-[11px] font-semibold text-zinc-950 transition hover:from-amber-300 hover:to-amber-400 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isSuggesting ? "…" : "Suggest"}
          </button>
          <button
            onClick={() => onToggleAuto(!autoSuggest)}
            title="Auto-suggest every 30s"
            className={`rounded-md border px-2 py-1 text-[10px] font-semibold uppercase tracking-wider transition ${
              autoSuggest
                ? "border-amber-300/50 bg-amber-300/15 text-amber-100"
                : "border-white/10 bg-white/[0.03] text-zinc-400 hover:bg-white/[0.06]"
            }`}
          >
            auto
          </button>
          <button
            onClick={onClose}
            aria-label="Close overlay"
            className="rounded-md border border-white/10 bg-white/[0.03] px-2 py-1 text-[10px] font-semibold text-zinc-400 transition hover:bg-rose-400/15 hover:text-rose-200"
          >
            ✕
          </button>
        </div>
      </header>
      {stuckOn && (
        <div className="shrink-0 border-b border-white/5 bg-amber-400/[0.06] px-3 py-1.5 text-[10px] text-amber-300">
          stuck on: <span className="text-amber-200">{stuckOn}</span>
        </div>
      )}
      <div className="flex-1 space-y-2.5 overflow-y-auto p-2.5">
        {cards.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-1 px-4 text-center">
            <p className="text-sm font-medium text-zinc-300">Ready</p>
            <p className="max-w-[26ch] text-[11px] leading-relaxed text-zinc-500">
              Hit <span className="text-amber-300">Suggest</span> or turn on{" "}
              <span className="text-amber-300">auto</span> to get live coaching
              cards here while you teach.
            </p>
          </div>
        ) : (
          cards.map((card, idx) => (
            <CardArticle
              key={idx}
              card={card}
              idx={idx}
              openVizIdx={openVizIdx}
              setOpenVizIdx={setOpenVizIdx}
            />
          ))
        )}
      </div>
    </div>
  );
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="text-[10px] font-semibold uppercase tracking-[0.18em] text-zinc-500">
      {children}
    </h3>
  );
}

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-zinc-500">
        {label}
      </span>
      {children}
      {hint && (
        <span className="mt-1 block text-[10px] text-zinc-500">{hint}</span>
      )}
    </label>
  );
}

function KeyField({
  step,
  label,
  required,
  value,
  placeholder,
  onChange,
  helpText,
}: {
  step?: string;
  label: string;
  required?: boolean;
  value: string;
  placeholder?: string;
  onChange: (v: string) => void;
  helpText?: string;
}) {
  const filled = !!value;
  return (
    <div
      className={`rounded-lg border p-2.5 transition ${
        filled
          ? "border-emerald-400/20 bg-emerald-400/[0.03]"
          : "border-amber-400/20 bg-amber-400/[0.04]"
      }`}
    >
      <div className="mb-1.5 flex items-center justify-between">
        <span className="text-[10px] font-medium uppercase tracking-wider text-zinc-400">
          {step && <span className="mr-1 text-zinc-600">{step}.</span>}
          {label}
          {required && !filled && (
            <span className="ml-1 text-rose-400">*</span>
          )}
        </span>
        <span
          className={`text-[10px] font-semibold ${
            filled ? "text-emerald-300" : "text-amber-300"
          }`}
        >
          {filled ? "✓ set" : "required"}
        </span>
      </div>
      <input
        type="password"
        className="w-full rounded-lg border border-white/10 bg-zinc-900/80 px-3 py-2 text-sm text-zinc-100 outline-none transition focus:border-amber-400/60 focus:bg-zinc-900"
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      {helpText && (
        <p
          className={`mt-1.5 text-[10px] leading-relaxed ${
            filled ? "text-emerald-300/70" : "text-amber-300/70"
          }`}
        >
          {helpText}
        </p>
      )}
    </div>
  );
}

function Chevron({ open }: { open: boolean }) {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 12 12"
      className={`text-zinc-500 transition-transform ${open ? "rotate-180" : ""}`}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
    >
      <path d="M3 4.5L6 7.5L9 4.5" strokeLinecap="round" />
    </svg>
  );
}

function StatusPill({ label, status }: { label: string; status: Status }) {
  const live = status === "live";
  const starting = status === "starting";
  const errored = status === "error";
  const color = live
    ? "bg-emerald-400"
    : starting
      ? "bg-amber-400"
      : errored
        ? "bg-rose-400"
        : "bg-zinc-600";
  return (
    <span className="flex items-center gap-1.5 rounded-full border border-white/5 bg-white/[0.03] px-2 py-0.5 text-[10px] text-zinc-400">
      <span
        className={`h-1.5 w-1.5 rounded-full ${color} ${live ? "pulse-dot shadow-[0_0_8px_currentColor]" : ""}`}
        style={live ? { color: "rgb(52,211,153)" } : undefined}
      />
      {label}
    </span>
  );
}

function NativeChromeButton({
  children,
  label,
  danger = false,
  onClick,
}: {
  children: React.ReactNode;
  label: string;
  danger?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={`rounded-full border px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wider transition ${
        danger
          ? "border-rose-400/30 bg-rose-400/10 text-rose-200 hover:bg-rose-400/20"
          : "border-white/10 bg-white/[0.035] text-zinc-400 hover:bg-white/[0.07] hover:text-zinc-200"
      }`}
    >
      {children}
    </button>
  );
}

function Toggle({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
}) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-white/5 bg-white/[0.02] px-3 py-2 text-[12px] text-zinc-300 transition hover:bg-white/[0.04]">
      <span>{label}</span>
      <span
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-4 w-7 shrink-0 cursor-pointer items-center rounded-full transition ${
          checked ? "bg-amber-400" : "bg-zinc-700"
        }`}
      >
        <span
          className={`inline-block h-3 w-3 transform rounded-full bg-white shadow transition ${
            checked ? "translate-x-3.5" : "translate-x-0.5"
          }`}
        />
      </span>
      <input
        type="checkbox"
        className="sr-only"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
    </label>
  );
}

function CheckButton({
  status,
  idleLabel,
  onClick,
}: {
  status: CheckStatus;
  idleLabel: string;
  onClick: () => void;
}) {
  const label =
    status === "checking"
      ? "Testing..."
      : status === "ok"
        ? "Works"
        : status === "error"
          ? "Retry"
          : idleLabel;
  const tone =
    status === "ok"
      ? "border-emerald-400/40 bg-emerald-400/10 text-emerald-200"
      : status === "error"
        ? "border-rose-400/40 bg-rose-400/10 text-rose-200"
        : "border-white/10 bg-white/[0.03] text-zinc-300 hover:bg-white/[0.06]";

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={status === "checking"}
      className={`rounded-md border px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider transition disabled:cursor-wait disabled:opacity-70 ${tone}`}
    >
      {label}
    </button>
  );
}

function TranscriptLine({ turn }: { turn: TranscriptTurn }) {
  const isTutor = turn.speaker === "tutor";
  return (
    <div className="flex gap-3">
      <div
        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold ${
          isTutor
            ? "bg-sky-400/15 text-sky-300 ring-1 ring-inset ring-sky-400/30"
            : "bg-emerald-400/15 text-emerald-300 ring-1 ring-inset ring-emerald-400/30"
        }`}
      >
        {isTutor ? "T" : "S"}
      </div>
      <div className="min-w-0 flex-1 leading-relaxed">
        <div className="mb-0.5 flex items-baseline gap-2">
          <span
            className={`text-[10px] font-semibold uppercase tracking-wider ${
              isTutor ? "text-sky-300" : "text-emerald-300"
            }`}
          >
            {turn.speaker}
          </span>
          <span className="text-[10px] text-zinc-600">
            {new Date(turn.startedAt).toLocaleTimeString(undefined, {
              hour: "2-digit",
              minute: "2-digit",
              second: "2-digit",
            })}
          </span>
        </div>
        <p className="text-[13px] text-zinc-200">{turn.text}</p>
      </div>
    </div>
  );
}

function EmptyState({ title, body }: { title: string; body: string }) {
  return (
    <div className="flex h-full min-h-[160px] flex-col items-center justify-center gap-1 text-center">
      <div className="mb-1 h-1 w-8 rounded-full bg-white/5" />
      <p className="text-sm font-medium text-zinc-300">{title}</p>
      <p className="max-w-[28ch] text-[12px] leading-relaxed text-zinc-500">
        {body}
      </p>
    </div>
  );
}

function ActivityLog({
  events,
  onClear,
}: {
  events: LogEvent[];
  onClear: () => void;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (ref.current) ref.current.scrollTop = ref.current.scrollHeight;
  }, [events]);

  const tone = (kind: LogEvent["kind"]) => {
    if (kind === "ok") return { dot: "bg-emerald-400", text: "text-emerald-300", glyph: "✓" };
    if (kind === "warn") return { dot: "bg-amber-400", text: "text-amber-300", glyph: "!" };
    if (kind === "error") return { dot: "bg-rose-400", text: "text-rose-300", glyph: "✗" };
    return { dot: "bg-zinc-500", text: "text-zinc-400", glyph: "·" };
  };

  return (
    <div className="rounded-lg border border-white/5 bg-white/[0.02]">
      <div className="flex items-center justify-between border-b border-white/5 px-3 py-2">
        <h3 className="text-[10px] font-semibold uppercase tracking-[0.18em] text-zinc-500">
          Activity
        </h3>
        <div className="flex items-center gap-2">
          <span className="text-[10px] text-zinc-600">{events.length}</span>
          {events.length > 0 && (
            <button
              onClick={onClear}
              className="text-[10px] text-zinc-500 hover:text-zinc-300"
              title="Clear log"
            >
              clear
            </button>
          )}
        </div>
      </div>
      <div ref={ref} className="max-h-44 space-y-1 overflow-y-auto px-3 py-2">
        {events.length === 0 && (
          <p className="text-[11px] leading-relaxed text-zinc-500">
            Steps will appear here as you start the mic, share your screen, and
            click Suggest. If something goes wrong, you'll see why.
          </p>
        )}
        {events.map((e) => {
          const t = tone(e.kind);
          return (
            <div
              key={e.id}
              className="flex items-start gap-2 text-[11px] leading-snug"
            >
              <span className="shrink-0 font-mono text-[10px] text-zinc-600">
                {new Date(e.t).toLocaleTimeString([], {
                  hour12: false,
                  minute: "2-digit",
                  second: "2-digit",
                })}
              </span>
              <span className={`shrink-0 ${t.text}`}>{t.glyph}</span>
              <span className="break-words text-zinc-300">{e.message}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function CaptureButton({
  label,
  status,
  onStart,
  onStop,
}: {
  label: string;
  status: Status;
  onStart: () => void;
  onStop: () => void;
}) {
  const live = status === "live";
  const starting = status === "starting";
  const errored = status === "error";
  const idle = !live && !starting && !errored;
  return (
    <button
      onClick={live ? onStop : onStart}
      disabled={starting}
      className={`group flex w-full items-center justify-between rounded-xl border px-3 py-2 text-[12px] font-medium transition ${
        live
          ? "border-emerald-400/30 bg-emerald-400/10 text-emerald-200 hover:bg-emerald-400/15"
          : errored
            ? "border-rose-400/30 bg-rose-400/10 text-rose-200 hover:bg-rose-400/15"
            : "border-white/10 bg-white/[0.02] text-zinc-300 hover:bg-white/[0.05]"
      } disabled:cursor-not-allowed disabled:opacity-60`}
    >
      <span className="flex items-center gap-2">
        <span
          className={`h-1.5 w-1.5 rounded-full ${
            live
              ? "bg-emerald-400 pulse-dot shadow-[0_0_8px_currentColor] text-emerald-400"
              : errored
                ? "bg-rose-400"
                : starting
                  ? "bg-amber-400 animate-pulse"
                  : "bg-zinc-600"
          }`}
        />
        <span>{label}</span>
      </span>
      <span
        className={`text-[10px] uppercase tracking-wider ${
          live ? "text-emerald-300" : "text-zinc-500"
        }`}
      >
        {live ? "stop" : starting ? "starting" : errored ? "retry" : idle ? "start" : ""}
      </span>
    </button>
  );
}
