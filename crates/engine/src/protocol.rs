//! Protocole JSON partagé avec `packages/core/src/protocol.ts`.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SlideData {
    pub label: String,
    pub lines: Vec<String>,
    pub credits: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PlanItem {
    pub title: String,
    pub slides: Vec<SlideData>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct Cursor {
    pub item: usize,
    pub slide: usize,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Command {
    Hello {
        pin: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        name: Option<String>,
    },
    Next,
    Previous,
    Goto {
        item: usize,
        slide: usize,
    },
    Black {
        on: bool,
    },
    LoadPlan {
        items: Vec<PlanItem>,
    },
    /// Change le thème de projection ; `scale` agrandit ou réduit le texte (1.0 = normal).
    SetTheme {
        id: String,
        scale: f64,
    },
}

/// Apparence de l'écran de projection.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Theme {
    pub id: String,
    pub scale: f64,
}

impl Default for Theme {
    fn default() -> Self {
        Self {
            id: "classique".into(),
            scale: 1.0,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ItemSummary {
    pub title: String,
    pub labels: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Snapshot {
    pub version: u64,
    pub items: Vec<ItemSummary>,
    pub cursor: Option<Cursor>,
    pub black: bool,
    pub theme: Theme,
    pub current: Option<SlideData>,
    pub next: Option<SlideData>,
}

// Les événements sont sérialisés aussitôt créés : la taille de la variante importe peu.
#[allow(clippy::large_enum_variant)]
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum ServerEvent {
    State { snapshot: Snapshot },
    Error { message: String },
}
