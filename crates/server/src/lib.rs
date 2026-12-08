//! Serveur local de la régie Jubila.
//!
//! Les téléphones des choristes ouvrent la télécommande (PWA) servie ici, puis
//! se connectent en WebSocket sur `/ws`. Le premier message doit être un `hello`
//! portant le code PIN affiché dans la régie ; ensuite, chaque commande est
//! appliquée au moteur partagé, et chaque changement d'état est diffusé à tous.

use std::collections::hash_map::RandomState;
use std::hash::{BuildHasher, Hasher};
use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::State;
use axum::response::{IntoResponse, Redirect};
use axum::routing::get;
use axum::Router;
use futures_util::{SinkExt, StreamExt};
use jubila_engine::{Command, Engine, ServerEvent, Snapshot};
use serde::Serialize;
use tokio::sync::broadcast;
use tower_http::services::ServeDir;

/// Port par défaut ; si occupé, le système en attribue un autre.
pub const DEFAULT_PORT: u16 = 7878;

/// État partagé entre la régie et les télécommandes.
pub struct Hub {
    engine: Mutex<Engine>,
    updates: broadcast::Sender<Snapshot>,
    pin: String,
}

impl Hub {
    pub fn new(pin: impl Into<String>) -> Arc<Self> {
        let (updates, _) = broadcast::channel(64);
        Arc::new(Self {
            engine: Mutex::new(Engine::new()),
            updates,
            pin: pin.into(),
        })
    }

    pub fn pin(&self) -> &str {
        &self.pin
    }

    pub fn snapshot(&self) -> Snapshot {
        self.engine.lock().expect("moteur verrouillé").snapshot()
    }

    /// Applique une commande et diffuse le nouvel état s'il a changé.
    pub fn apply(&self, command: Command) -> Result<Snapshot, String> {
        let (changed, snapshot) = {
            let mut engine = self.engine.lock().map_err(|_| "moteur indisponible")?;
            let changed = engine.apply(command).map_err(|e| e.to_string())?;
            (changed, engine.snapshot())
        };
        if changed {
            // Aucune erreur si personne n'écoute.
            let _ = self.updates.send(snapshot.clone());
        }
        Ok(snapshot)
    }

    pub fn subscribe(&self) -> broadcast::Receiver<Snapshot> {
        self.updates.subscribe()
    }
}

/// Code PIN à 6 chiffres, tiré au hasard à chaque lancement.
pub fn generate_pin() -> String {
    let mut hasher = RandomState::new().build_hasher();
    hasher.write_u128(
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or_default(),
    );
    format!("{:06}", hasher.finish() % 1_000_000)
}

/// Commandes qu'une télécommande a le droit d'envoyer ; le plan et le thème
/// restent réservés à la régie.
fn allowed_from_remote(command: &Command) -> bool {
    matches!(
        command,
        Command::Next | Command::Previous | Command::Goto { .. } | Command::Black { .. }
    )
}

fn event_text(event: &ServerEvent) -> Message {
    Message::Text(
        serde_json::to_string(event)
            .expect("événement sérialisable")
            .into(),
    )
}

fn error(message: impl Into<String>) -> Message {
    event_text(&ServerEvent::Error {
        message: message.into(),
    })
}

async fn handle_socket(socket: WebSocket, hub: Arc<Hub>) {
    let (mut sink, mut stream) = socket.split();

    // 1. Appairage : le premier message doit être `hello` avec le bon PIN.
    let paired = match stream.next().await {
        Some(Ok(Message::Text(text))) => matches!(
            serde_json::from_str::<Command>(&text),
            Ok(Command::Hello { pin, .. }) if pin == hub.pin()
        ),
        _ => false,
    };
    if !paired {
        let _ = sink.send(error("code PIN incorrect")).await;
        let _ = sink.close().await;
        return;
    }

    // 2. État initial, puis diffusion des changements.
    let mut updates = hub.subscribe();
    let initial = ServerEvent::State {
        snapshot: hub.snapshot(),
    };
    if sink.send(event_text(&initial)).await.is_err() {
        return;
    }

    loop {
        tokio::select! {
            update = updates.recv() => match update {
                Ok(snapshot) => {
                    if sink.send(event_text(&ServerEvent::State { snapshot })).await.is_err() {
                        break;
                    }
                }
                // Client trop lent : on lui renvoie l'état courant complet.
                Err(broadcast::error::RecvError::Lagged(_)) => {
                    let snapshot = hub.snapshot();
                    if sink.send(event_text(&ServerEvent::State { snapshot })).await.is_err() {
                        break;
                    }
                }
                Err(broadcast::error::RecvError::Closed) => break,
            },
            incoming = stream.next() => match incoming {
                Some(Ok(Message::Text(text))) => {
                    let reply = match serde_json::from_str::<Command>(&text) {
                        Ok(cmd) if allowed_from_remote(&cmd) => hub.apply(cmd).err(),
                        Ok(_) => Some("commande réservée à la régie".to_string()),
                        Err(e) => Some(format!("commande illisible : {e}")),
                    };
                    if let Some(message) = reply {
                        if sink.send(error(message)).await.is_err() {
                            break;
                        }
                    }
                }
                Some(Ok(Message::Close(_))) | None | Some(Err(_)) => break,
                Some(Ok(_)) => {}
            },
        }
    }
}

async fn ws_handler(ws: WebSocketUpgrade, State(hub): State<Arc<Hub>>) -> impl IntoResponse {
    ws.on_upgrade(move |socket| handle_socket(socket, hub))
}

/// Routes du serveur ; `remote_dir` contient la PWA construite (`apps/remote/dist`).
pub fn router(hub: Arc<Hub>, remote_dir: Option<PathBuf>) -> Router {
    let mut app = Router::new()
        .route("/health", get(|| async { "ok" }))
        .route("/ws", get(ws_handler))
        .route("/", get(|| async { Redirect::temporary("/remote/") }));
    if let Some(dir) = remote_dir {
        app = app.nest_service(
            "/remote",
            ServeDir::new(dir).append_index_html_on_directories(true),
        );
    }
    app.with_state(hub)
}

/// Lance le serveur sur toutes les interfaces. Renvoie l'adresse réellement liée.
pub async fn serve(
    hub: Arc<Hub>,
    port: u16,
    remote_dir: Option<PathBuf>,
) -> std::io::Result<(SocketAddr, tokio::task::JoinHandle<()>)> {
    let any = IpAddr::V4(Ipv4Addr::UNSPECIFIED);
    let listener = match tokio::net::TcpListener::bind(SocketAddr::new(any, port)).await {
        Ok(l) => l,
        Err(_) => tokio::net::TcpListener::bind(SocketAddr::new(any, 0)).await?,
    };
    let addr = listener.local_addr()?;
    let app = router(hub, remote_dir);
    let task = tokio::spawn(async move {
        let _ = axum::serve(listener, app).await;
    });
    Ok((addr, task))
}

/// Informations d'appairage affichées dans la régie.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Pairing {
    pub url: String,
    pub pin: String,
    /// QR code de l'URL complète (PIN inclus), en SVG.
    pub qr_svg: String,
}

impl Pairing {
    pub fn new(port: u16, pin: &str) -> Self {
        let ip = local_ip_address::local_ip().unwrap_or(IpAddr::V4(Ipv4Addr::LOCALHOST));
        let url = format!("http://{ip}:{port}/remote/?pin={pin}");
        let qr_svg = qrcode::QrCode::new(url.as_bytes())
            .map(|code| {
                code.render::<qrcode::render::svg::Color<'_>>()
                    .min_dimensions(220, 220)
                    .quiet_zone(true)
                    .build()
            })
            .unwrap_or_default();
        Self {
            url,
            pin: pin.to_string(),
            qr_svg,
        }
    }
}
