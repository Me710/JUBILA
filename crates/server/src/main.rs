//! Serveur autonome, pratique pour tester la télécommande sans l'application de bureau :
//! `cargo run -p jubila-server` puis ouvrir l'URL affichée sur un téléphone.

use jubila_engine::{Command, PlanItem, SlideData};
use jubila_server::{generate_pin, serve, Hub, Pairing, DEFAULT_PORT};

#[tokio::main]
async fn main() -> std::io::Result<()> {
    let hub = Hub::new(generate_pin());
    let slide = |label: &str, lines: &[&str]| SlideData {
        label: label.into(),
        lines: lines.iter().map(|l| l.to_string()).collect(),
        credits: "Domaine public".into(),
    };
    // Plan de démonstration.
    hub.apply(Command::LoadPlan {
        items: vec![PlanItem {
            title: "Il est né le divin Enfant".into(),
            slides: vec![
                slide(
                    "Refrain",
                    &[
                        "Il est né le divin Enfant,",
                        "Jouez hautbois, résonnez musettes !",
                    ],
                ),
                slide(
                    "Couplet 1",
                    &[
                        "Depuis plus de quatre mille ans,",
                        "Nous le promettaient les prophètes ;",
                    ],
                ),
            ],
        }],
    })
    .expect("plan de démonstration");

    let remote = std::env::var_os("JUBILA_REMOTE_DIR")
        .map(Into::into)
        .or_else(|| Some(concat!(env!("CARGO_MANIFEST_DIR"), "/../../apps/remote/dist").into()));
    let port = std::env::var("PORT")
        .ok()
        .and_then(|p| p.parse().ok())
        .unwrap_or(DEFAULT_PORT);
    let (addr, task) = serve(hub.clone(), port, remote).await?;
    let pairing = Pairing::new(addr.port(), hub.pin());
    println!("Jubila — serveur local sur le port {}", addr.port());
    println!("Télécommande : {}", pairing.url);
    println!("Code PIN : {}", pairing.pin);
    let _ = task.await;
    Ok(())
}
