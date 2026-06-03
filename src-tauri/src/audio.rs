// Audio capture skeleton.
//
// cpal::Stream is `!Send` because some audio backends (CoreAudio in particular)
// require the stream live on the thread that created it. So we run cpal on a
// dedicated worker thread and drive it from Tauri-land via an mpsc channel —
// the Tauri-managed state only holds the channel sender.
//
// MVP this turn: default input device only (microphone).
// Next turn: WASAPI loopback (Windows) + CoreAudio aggregate device (macOS)
// for system audio (= student voice from any video-call app).

use base64::{engine::general_purpose::STANDARD, Engine as _};
use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use parking_lot::Mutex;
use serde::Serialize;
use std::sync::mpsc::{self, Sender};
use std::thread;
use tauri::{AppHandle, Emitter};

enum AudioCmd {
    Start { speaker: String, respond: Sender<Result<(), String>> },
    Stop,
}

pub struct AudioState {
    tx: Mutex<Option<Sender<AudioCmd>>>,
}

impl Default for AudioState {
    fn default() -> Self {
        Self { tx: Mutex::new(None) }
    }
}

#[derive(Clone, Serialize)]
pub struct AudioChunk {
    /// Base64-encoded f32-LE PCM samples, native sample rate / channels.
    pub data: String,
    pub sample_rate: u32,
    pub channels: u16,
    /// "tutor" | "student" — frontend uses this to attribute the transcript stream.
    pub speaker: String,
}

#[derive(Clone, Serialize)]
pub struct AudioError {
    pub message: String,
}

fn audio_thread(rx: mpsc::Receiver<AudioCmd>, app: AppHandle) {
    let mut stream: Option<cpal::Stream> = None;

    while let Ok(cmd) = rx.recv() {
        match cmd {
            AudioCmd::Stop => {
                drop(stream.take()); // dropping ends capture
            }
            AudioCmd::Start { speaker, respond } => {
                drop(stream.take()); // drop any previous before building new
                match build_input_stream(app.clone(), speaker) {
                    Ok(s) => {
                        if let Err(e) = s.play() {
                            let _ = respond.send(Err(format!("stream.play: {e}")));
                            continue;
                        }
                        stream = Some(s);
                        let _ = respond.send(Ok(()));
                    }
                    Err(e) => {
                        let _ = respond.send(Err(e));
                    }
                }
            }
        }
    }
}

fn build_input_stream(app: AppHandle, speaker: String) -> Result<cpal::Stream, String> {
    let host = cpal::default_host();
    let device = host
        .default_input_device()
        .ok_or_else(|| "no default input device".to_string())?;

    let config = device
        .default_input_config()
        .map_err(|e| format!("default_input_config: {e}"))?;

    let sample_rate = config.sample_rate().0;
    let channels = config.channels();
    let sample_format = config.sample_format();
    let stream_config: cpal::StreamConfig = config.into();

    let speaker = std::sync::Arc::new(speaker);

    let app_err = app.clone();
    let speaker_err = speaker.clone();
    let err_fn = move |err| {
        let _ = app_err.emit(
            "audio-error",
            AudioError {
                message: format!("{}: {err}", speaker_err),
            },
        );
    };

    let speaker_data = speaker.clone();
    let app_data = app.clone();
    let emit_chunk = move |bytes: Vec<u8>| {
        let _ = app_data.emit(
            "audio-chunk",
            AudioChunk {
                data: STANDARD.encode(&bytes),
                sample_rate,
                channels,
                speaker: speaker_data.as_str().to_string(),
            },
        );
    };

    let stream = match sample_format {
        cpal::SampleFormat::F32 => {
            let cb = emit_chunk.clone();
            device.build_input_stream(
                &stream_config,
                move |data: &[f32], _| {
                    let bytes: Vec<u8> = data.iter().flat_map(|s| s.to_le_bytes()).collect();
                    cb(bytes);
                },
                err_fn,
                None,
            )
        }
        cpal::SampleFormat::I16 => {
            let cb = emit_chunk.clone();
            device.build_input_stream(
                &stream_config,
                move |data: &[i16], _| {
                    let bytes: Vec<u8> = data
                        .iter()
                        .flat_map(|s| (*s as f32 / i16::MAX as f32).to_le_bytes())
                        .collect();
                    cb(bytes);
                },
                err_fn,
                None,
            )
        }
        cpal::SampleFormat::U16 => {
            let cb = emit_chunk.clone();
            device.build_input_stream(
                &stream_config,
                move |data: &[u16], _| {
                    let bytes: Vec<u8> = data
                        .iter()
                        .flat_map(|s| {
                            let f = (*s as f32 - u16::MAX as f32 / 2.0) / (u16::MAX as f32 / 2.0);
                            f.to_le_bytes()
                        })
                        .collect();
                    cb(bytes);
                },
                err_fn,
                None,
            )
        }
        other => return Err(format!("unsupported sample format: {other:?}")),
    }
    .map_err(|e| format!("build_input_stream: {e}"))?;

    Ok(stream)
}

pub fn start_capture(
    app: AppHandle,
    state: &AudioState,
    speaker: String,
) -> Result<(), String> {
    let mut tx_guard = state.tx.lock();

    // Lazily spawn the audio worker thread on first use.
    if tx_guard.is_none() {
        let (tx, rx) = mpsc::channel::<AudioCmd>();
        let app_for_thread = app.clone();
        thread::spawn(move || audio_thread(rx, app_for_thread));
        *tx_guard = Some(tx);
    }

    let (respond_tx, respond_rx) = mpsc::channel::<Result<(), String>>();
    tx_guard
        .as_ref()
        .unwrap()
        .send(AudioCmd::Start {
            speaker,
            respond: respond_tx,
        })
        .map_err(|e| format!("send Start: {e}"))?;
    drop(tx_guard); // release lock while we wait for the worker

    respond_rx
        .recv()
        .map_err(|e| format!("recv start ack: {e}"))?
}

pub fn stop_capture(state: &AudioState) {
    if let Some(tx) = state.tx.lock().as_ref() {
        let _ = tx.send(AudioCmd::Stop);
    }
}
