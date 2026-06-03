// Thin Tauri runtime adapter. Detects whether we're running inside the
// Tauri shell vs a plain browser, and exposes typed wrappers for the
// commands defined in src-tauri/src/lib.rs.

import type { UnlistenFn } from "@tauri-apps/api/event";

export function isTauri(): boolean {
  if (typeof window === "undefined") return false;
  return (
    "__TAURI_INTERNALS__" in window ||
    "__TAURI__" in window ||
    "__TAURI_METADATA__" in window
  );
}

export type AudioChunkEvent = {
  data: string; // base64 f32-LE PCM
  sample_rate: number;
  channels: number;
  speaker: "tutor" | "student";
};

export async function startNativeAudio(speaker: "tutor" | "student") {
  if (!isTauri()) throw new Error("Native audio only available inside Tauri");
  const { invoke } = await import("@tauri-apps/api/core");
  await invoke("start_audio", { speaker });
}

export async function stopNativeAudio() {
  if (!isTauri()) return;
  const { invoke } = await import("@tauri-apps/api/core");
  await invoke("stop_audio");
}

export async function setAlwaysOnTop(onTop: boolean) {
  if (!isTauri()) return;
  const { invoke } = await import("@tauri-apps/api/core");
  await invoke("set_always_on_top", { onTop });
}

export async function minimizeNativeWindow() {
  if (!isTauri()) return;
  const { getCurrentWindow } = await import("@tauri-apps/api/window");
  await getCurrentWindow().minimize();
}

export async function closeNativeWindow() {
  if (!isTauri()) return;
  const { getCurrentWindow } = await import("@tauri-apps/api/window");
  await getCurrentWindow().close();
}

export async function onAudioChunk(
  cb: (chunk: AudioChunkEvent) => void,
): Promise<UnlistenFn> {
  if (!isTauri()) return () => undefined;
  const { listen } = await import("@tauri-apps/api/event");
  return listen<AudioChunkEvent>("audio-chunk", (event) => cb(event.payload));
}

export async function onSuggestHotkey(
  cb: () => void,
): Promise<UnlistenFn> {
  if (!isTauri()) return () => undefined;
  const { listen } = await import("@tauri-apps/api/event");
  return listen("suggest-now", () => cb());
}

export async function onHighlightHotkey(
  cb: () => void,
): Promise<UnlistenFn> {
  if (!isTauri()) return () => undefined;
  const { listen } = await import("@tauri-apps/api/event");
  return listen("toggle-highlight", () => cb());
}
