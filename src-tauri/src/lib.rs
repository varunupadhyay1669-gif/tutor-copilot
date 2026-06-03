mod audio;

use audio::AudioState;
use tauri::Emitter;
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

#[tauri::command]
fn start_audio(
    app: tauri::AppHandle,
    speaker: String,
    state: tauri::State<'_, AudioState>,
) -> Result<(), String> {
    audio::start_capture(app, state.inner(), speaker)
}

#[tauri::command]
fn stop_audio(state: tauri::State<'_, AudioState>) {
    audio::stop_capture(state.inner());
}

#[tauri::command]
fn set_always_on_top(window: tauri::Window, on_top: bool) -> Result<(), String> {
    window
        .set_always_on_top(on_top)
        .map_err(|e| format!("set_always_on_top: {e}"))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(AudioState::default())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, shortcut, event| {
                    if event.state() == ShortcutState::Pressed {
                        if shortcut.matches(Modifiers::SUPER | Modifiers::SHIFT, Code::Space)
                            || shortcut.matches(Modifiers::CONTROL | Modifiers::SHIFT, Code::Space)
                        {
                            let _ = app.emit("suggest-now", ());
                        } else if shortcut
                            .matches(Modifiers::SUPER | Modifiers::SHIFT, Code::KeyH)
                            || shortcut
                                .matches(Modifiers::CONTROL | Modifiers::SHIFT, Code::KeyH)
                        {
                            let _ = app.emit("toggle-highlight", ());
                        }
                    }
                })
                .build(),
        )
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }

            // Register hotkeys: Cmd/Ctrl+Shift+Space → suggest, Cmd/Ctrl+Shift+H → highlight.
            let gs = app.global_shortcut();
            let combos = [
                Shortcut::new(Some(Modifiers::SUPER | Modifiers::SHIFT), Code::Space),
                Shortcut::new(Some(Modifiers::CONTROL | Modifiers::SHIFT), Code::Space),
                Shortcut::new(Some(Modifiers::SUPER | Modifiers::SHIFT), Code::KeyH),
                Shortcut::new(Some(Modifiers::CONTROL | Modifiers::SHIFT), Code::KeyH),
            ];
            for sc in combos {
                if let Err(e) = gs.register(sc) {
                    log::warn!("failed to register {sc:?}: {e}");
                }
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            start_audio,
            stop_audio,
            set_always_on_top
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
