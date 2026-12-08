//! Test de bout en bout : deux télécommandes réelles sur un vrai serveur.

use futures_util::{SinkExt, StreamExt};
use jubila_engine::{Command, PlanItem, SlideData};
use jubila_server::{serve, Hub};
use serde_json::{json, Value};
use tokio_tungstenite::{connect_async, tungstenite::Message};

type Ws =
    tokio_tungstenite::WebSocketStream<tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>>;

async fn next_json(ws: &mut Ws) -> Value {
    loop {
        if let Message::Text(text) = ws.next().await.expect("message").expect("ws") {
            return serde_json::from_str(&text).unwrap();
        }
    }
}

async fn connect(port: u16, pin: &str) -> Ws {
    let (mut ws, _) = connect_async(format!("ws://127.0.0.1:{port}/ws"))
        .await
        .unwrap();
    ws.send(Message::text(
        json!({"type": "hello", "pin": pin}).to_string(),
    ))
    .await
    .unwrap();
    ws
}

fn plan() -> Command {
    let slide = |l: &str| SlideData {
        label: l.into(),
        lines: vec![l.into()],
        credits: String::new(),
    };
    Command::LoadPlan {
        items: vec![PlanItem {
            title: "Entrée".into(),
            slides: vec![slide("R"), slide("C1")],
        }],
    }
}

#[tokio::test]
async fn deux_telecommandes_restent_synchronisees() {
    let hub = Hub::new("123456");
    hub.apply(plan()).unwrap();
    let (addr, _task) = serve(hub.clone(), 0, None).await.unwrap();

    let mut a = connect(addr.port(), "123456").await;
    let mut b = connect(addr.port(), "123456").await;
    assert_eq!(next_json(&mut a).await["snapshot"]["cursor"]["slide"], 0);
    assert_eq!(next_json(&mut b).await["snapshot"]["cursor"]["slide"], 0);

    // A avance : B reçoit le nouvel état.
    a.send(Message::text(r#"{"type":"next"}"#)).await.unwrap();
    let seen_by_b = next_json(&mut b).await;
    assert_eq!(seen_by_b["snapshot"]["cursor"]["slide"], 1);
    assert_eq!(seen_by_b["snapshot"]["current"]["label"], "C1");
    assert_eq!(hub.snapshot().cursor.unwrap().slide, 1);
}

#[tokio::test]
async fn mauvais_pin_refuse() {
    let hub = Hub::new("123456");
    let (addr, _task) = serve(hub, 0, None).await.unwrap();
    let mut ws = connect(addr.port(), "000000").await;
    let reply = next_json(&mut ws).await;
    assert_eq!(reply["type"], "error");
    assert!(reply["message"].as_str().unwrap().contains("PIN"));
}

#[tokio::test]
async fn une_telecommande_ne_peut_pas_changer_le_plan() {
    let hub = Hub::new("1");
    hub.apply(plan()).unwrap();
    let (addr, _task) = serve(hub.clone(), 0, None).await.unwrap();
    let mut ws = connect(addr.port(), "1").await;
    next_json(&mut ws).await;
    ws.send(Message::text(r#"{"type":"loadPlan","items":[]}"#))
        .await
        .unwrap();
    assert_eq!(next_json(&mut ws).await["type"], "error");
    assert_eq!(hub.snapshot().items.len(), 1);
}

#[test]
fn le_pin_a_six_chiffres() {
    let pin = jubila_server::generate_pin();
    assert_eq!(pin.len(), 6);
    assert!(pin.chars().all(|c| c.is_ascii_digit()));
}

#[test]
fn l_appairage_produit_un_qr_code() {
    let p = jubila_server::Pairing::new(7878, "424242");
    assert!(p.url.ends_with(":7878/remote/?pin=424242"));
    assert!(p.qr_svg.starts_with("<?xml") || p.qr_svg.contains("<svg"));
}
