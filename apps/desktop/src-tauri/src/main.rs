// Évite une console supplémentaire sous Windows en version publiée.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::sync::Mutex;

use cantique_engine::{Command, Engine, Snapshot};
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder};

struct EngineState(Mutex<Engine>);

/// Applique une commande et diffuse le nouvel état à toutes les fenêtres.
#[tauri::command]
fn engine_command(
    command: Command,
    state: State<'_, EngineState>,
    app: AppHandle,
) -> Result<(), String> {
    let snapshot = {
        let mut engine = state
            .0
            .lock()
            .map_err(|_| "moteur indisponible".to_string())?;
        engine.apply(command).map_err(|e| e.to_string())?;
        engine.snapshot()
    };
    app.emit("snapshot", snapshot).map_err(|e| e.to_string())
}

#[tauri::command]
fn engine_snapshot(state: State<'_, EngineState>) -> Result<Snapshot, String> {
    let engine = state
        .0
        .lock()
        .map_err(|_| "moteur indisponible".to_string())?;
    Ok(engine.snapshot())
}

/// Ouvre la fenêtre de projection, en plein écran sur le second écran s'il existe.
#[tauri::command]
fn open_projection(app: AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window("projection") {
        return window.set_focus().map_err(|e| e.to_string());
    }
    let primary = app.primary_monitor().map_err(|e| e.to_string())?;
    let target = app
        .available_monitors()
        .map_err(|e| e.to_string())?
        .into_iter()
        .find(|m| {
            primary
                .as_ref()
                .is_none_or(|p| p.position() != m.position())
        });

    let window = WebviewWindowBuilder::new(
        &app,
        "projection",
        WebviewUrl::App("index.html#/projection".into()),
    )
    .title("Cantique — Projection")
    .inner_size(1280.0, 720.0)
    .build()
    .map_err(|e| e.to_string())?;

    if let Some(monitor) = target {
        window
            .set_position(*monitor.position())
            .map_err(|e| e.to_string())?;
        window.set_fullscreen(true).map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn main() {
    tauri::Builder::default()
        .manage(EngineState(Mutex::new(Engine::new())))
        .invoke_handler(tauri::generate_handler![
            engine_command,
            engine_snapshot,
            open_projection
        ])
        .run(tauri::generate_context!())
        .expect("impossible de démarrer Cantique");
}
