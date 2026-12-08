// Évite une console supplémentaire sous Windows en version publiée.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use jubila_engine::{Command, Snapshot};
use jubila_library::{Library, SearchHit};
use jubila_server::{generate_pin, serve, Hub, Pairing, DEFAULT_PORT};
use serde::Serialize;
use serde_json::Value;
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder};
use tokio::sync::broadcast::error::RecvError;

struct AppState {
    hub: Arc<Hub>,
    library: Mutex<Library>,
    pairing: Arc<Mutex<Option<Pairing>>>,
}

type CmdResult<T> = Result<T, String>;

fn lock<T>(m: &Mutex<T>) -> CmdResult<std::sync::MutexGuard<'_, T>> {
    m.lock().map_err(|_| "ressource indisponible".to_string())
}

// ——— Import d'une page web ———

const PAGE_LIMIT: usize = 3 * 1024 * 1024;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct FetchedPage {
    final_url: String,
    html: String,
}

/// Télécharge une page web demandée par l'utilisateur (import de paroles).
/// Côté Rust : pas de restriction CORS, taille et délai bornés.
#[tauri::command]
async fn fetch_page(url: String) -> CmdResult<FetchedPage> {
    let parsed = reqwest::Url::parse(url.trim()).map_err(|_| "Adresse invalide.".to_string())?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return Err("Seules les adresses http(s) sont acceptées.".into());
    }
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(12))
        .redirect(reqwest::redirect::Policy::limited(5))
        .user_agent(concat!(
            "Jubila/",
            env!("CARGO_PKG_VERSION"),
            " (import de paroles)"
        ))
        .build()
        .map_err(|e| e.to_string())?;
    let mut response = client
        .get(parsed)
        .send()
        .await
        .map_err(|_| "Page injoignable.".to_string())?;
    if !response.status().is_success() {
        return Err(format!("Le site a répondu {}.", response.status().as_u16()));
    }
    let final_url = response.url().to_string();
    let mut body = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|_| "Téléchargement interrompu.".to_string())?
    {
        body.extend_from_slice(&chunk);
        if body.len() > PAGE_LIMIT {
            return Err("Page trop volumineuse.".into());
        }
    }
    Ok(FetchedPage {
        final_url,
        html: String::from_utf8_lossy(&body).into_owned(),
    })
}

// ——— Moteur de présentation ———

/// Applique une commande ; le nouvel état est diffusé aux fenêtres et aux téléphones.
#[tauri::command]
fn engine_command(command: Command, state: State<'_, AppState>) -> CmdResult<Snapshot> {
    state.hub.apply(command)
}

#[tauri::command]
fn engine_snapshot(state: State<'_, AppState>) -> Snapshot {
    state.hub.snapshot()
}

/// Ouvre la fenêtre de projection, en plein écran sur le second écran s'il existe.
#[tauri::command]
fn open_projection(app: AppHandle) -> CmdResult<()> {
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
    .title("Jubila — Projection")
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

/// Adresse, code PIN et QR code pour appairer un téléphone ; `None` tant que le serveur démarre.
#[tauri::command]
fn pairing_info(state: State<'_, AppState>) -> CmdResult<Option<Pairing>> {
    Ok(lock(&state.pairing)?.clone())
}

// ——— Bibliothèque ———

fn parse_all(rows: Vec<String>) -> CmdResult<Vec<Value>> {
    rows.iter()
        .map(|r| serde_json::from_str(r).map_err(|e| e.to_string()))
        .collect()
}

#[tauri::command]
fn library_list(state: State<'_, AppState>) -> CmdResult<Vec<Value>> {
    parse_all(lock(&state.library)?.list().map_err(|e| e.to_string())?)
}

#[tauri::command]
fn library_upsert(song: Value, state: State<'_, AppState>) -> CmdResult<String> {
    lock(&state.library)?
        .upsert(&song.to_string())
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn library_remove(id: String, state: State<'_, AppState>) -> CmdResult<bool> {
    lock(&state.library)?.remove(&id).map_err(|e| e.to_string())
}

/// Ajoute le catalogue livré avec l'app sans écraser les chants modifiés par la paroisse.
#[tauri::command]
fn library_seed(songs: Vec<Value>, state: State<'_, AppState>) -> CmdResult<usize> {
    let rows: Vec<String> = songs.iter().map(Value::to_string).collect();
    lock(&state.library)?.seed(&rows).map_err(|e| e.to_string())
}

#[derive(Serialize)]
struct Hit {
    id: String,
    score: f64,
}

#[tauri::command]
fn library_search(query: String, limit: usize, state: State<'_, AppState>) -> CmdResult<Vec<Hit>> {
    let hits = lock(&state.library)?
        .search(&query, limit)
        .map_err(|e| e.to_string())?;
    Ok(hits
        .into_iter()
        .map(|SearchHit { id, score }| Hit { id, score })
        .collect())
}

/// Dossier de la télécommande : ressource empaquetée, sinon `apps/remote/dist` en développement.
fn remote_dir(app: &AppHandle) -> Option<PathBuf> {
    let bundled = app.path().resource_dir().ok().map(|d| d.join("remote"));
    let dev = PathBuf::from(concat!(env!("CARGO_MANIFEST_DIR"), "/../../remote/dist"));
    [bundled, Some(dev)]
        .into_iter()
        .flatten()
        .find(|d| d.join("index.html").exists())
}

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&data_dir)?;
            let library = Library::open(data_dir.join("bibliotheque.sqlite"))?;
            let hub = Hub::new(generate_pin());
            let pairing = Arc::new(Mutex::new(None));

            // Chaque changement d'état est relayé aux fenêtres (régie et projection).
            let mut updates = hub.subscribe();
            let handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                loop {
                    match updates.recv().await {
                        Ok(snapshot) => {
                            let _ = handle.emit("snapshot", snapshot);
                        }
                        Err(RecvError::Lagged(_)) => continue,
                        Err(RecvError::Closed) => break,
                    }
                }
            });

            // Serveur local pour les téléphones.
            let (server_hub, server_pairing, remote) =
                (hub.clone(), pairing.clone(), remote_dir(app.handle()));
            tauri::async_runtime::spawn(async move {
                match serve(server_hub.clone(), DEFAULT_PORT, remote).await {
                    Ok((addr, task)) => {
                        if let Ok(mut p) = server_pairing.lock() {
                            *p = Some(Pairing::new(addr.port(), server_hub.pin()));
                        }
                        let _ = task.await;
                    }
                    Err(e) => eprintln!("serveur local indisponible : {e}"),
                }
            });

            app.manage(AppState {
                hub,
                library: Mutex::new(library),
                pairing,
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            fetch_page,
            engine_command,
            engine_snapshot,
            open_projection,
            pairing_info,
            library_list,
            library_upsert,
            library_remove,
            library_seed,
            library_search
        ])
        .run(tauri::generate_context!())
        .expect("impossible de démarrer Jubila");
}
