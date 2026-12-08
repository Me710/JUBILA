//! Moteur de présentation de Jubila.
//!
//! Le moteur est l'unique source de vérité : la régie, l'écran de projection
//! et chaque télécommande envoient des [`Command`] et reçoivent un [`Snapshot`].
//! Deux télécommandes ne peuvent donc jamais se désynchroniser.

pub mod protocol;

pub use protocol::*;

/// Erreur renvoyée quand une commande ne peut pas s'appliquer.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum EngineError {
    /// La position demandée n'existe pas dans le plan.
    OutOfRange { item: usize, slide: usize },
    /// `hello` est géré par la couche réseau, pas par le moteur.
    NotACommand,
}

impl std::fmt::Display for EngineError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::OutOfRange { item, slide } => {
                write!(
                    f,
                    "position inexistante : chant {item}, diapositive {slide}"
                )
            }
            Self::NotACommand => write!(f, "message réservé à l'appairage"),
        }
    }
}

impl std::error::Error for EngineError {}

#[derive(Debug, Default)]
pub struct Engine {
    items: Vec<PlanItem>,
    cursor: Option<Cursor>,
    black: bool,
    theme: Theme,
    version: u64,
}

impl Engine {
    pub fn new() -> Self {
        Self::default()
    }

    /// Applique une commande. Renvoie `true` si l'état a changé.
    pub fn apply(&mut self, command: Command) -> Result<bool, EngineError> {
        let before = (self.cursor, self.black, self.theme.clone());
        match command {
            Command::Hello { .. } => return Err(EngineError::NotACommand),
            Command::LoadPlan { items } => {
                self.items = items;
                self.cursor = self.first_from(0);
                self.black = false;
                self.version += 1;
                return Ok(true);
            }
            Command::Next => self.cursor = self.step_forward(),
            Command::Previous => self.cursor = self.step_backward(),
            Command::Goto { item, slide } => {
                let exists = self.items.get(item).is_some_and(|i| slide < i.slides.len());
                if !exists {
                    return Err(EngineError::OutOfRange { item, slide });
                }
                self.cursor = Some(Cursor { item, slide });
            }
            Command::Black { on } => self.black = on,
            Command::SetTheme { id, scale } => {
                // Bornes raisonnables : lisible au fond de l'église sans déborder.
                self.theme = Theme {
                    id,
                    scale: scale.clamp(0.5, 2.0),
                };
            }
        }
        let changed = before != (self.cursor, self.black, self.theme.clone());
        if changed {
            self.version += 1;
        }
        Ok(changed)
    }

    /// Première diapositive existante à partir du chant `item`.
    fn first_from(&self, item: usize) -> Option<Cursor> {
        (item..self.items.len())
            .find(|&i| !self.items[i].slides.is_empty())
            .map(|i| Cursor { item: i, slide: 0 })
    }

    /// Dernière diapositive existante avant le chant `item` (exclu).
    fn last_before(&self, item: usize) -> Option<Cursor> {
        (0..item)
            .rev()
            .find(|&i| !self.items[i].slides.is_empty())
            .map(|i| Cursor {
                item: i,
                slide: self.items[i].slides.len() - 1,
            })
    }

    fn step_forward(&self) -> Option<Cursor> {
        let Some(c) = self.cursor else {
            return self.first_from(0);
        };
        if c.slide + 1 < self.items[c.item].slides.len() {
            return Some(Cursor {
                item: c.item,
                slide: c.slide + 1,
            });
        }
        // Fin du plan : on reste sur la dernière diapositive.
        self.first_from(c.item + 1).or(Some(c))
    }

    fn step_backward(&self) -> Option<Cursor> {
        let c = self.cursor?;
        if c.slide > 0 {
            return Some(Cursor {
                item: c.item,
                slide: c.slide - 1,
            });
        }
        self.last_before(c.item).or(Some(c))
    }

    fn slide_at(&self, cursor: Option<Cursor>) -> Option<SlideData> {
        let c = cursor?;
        self.items.get(c.item)?.slides.get(c.slide).cloned()
    }

    /// Ce que voient l'écran et les télécommandes.
    pub fn snapshot(&self) -> Snapshot {
        let next_cursor = self.step_forward().filter(|n| Some(*n) != self.cursor);
        Snapshot {
            version: self.version,
            items: self
                .items
                .iter()
                .map(|i| ItemSummary {
                    title: i.title.clone(),
                    labels: i.slides.iter().map(|s| s.label.clone()).collect(),
                })
                .collect(),
            cursor: self.cursor,
            black: self.black,
            theme: self.theme.clone(),
            current: self.slide_at(self.cursor),
            next: self.slide_at(next_cursor),
        }
    }

    /// Décode une commande JSON, l'applique et renvoie l'événement à diffuser.
    pub fn handle_json(&mut self, raw: &str) -> ServerEvent {
        let result = serde_json::from_str::<Command>(raw)
            .map_err(|e| format!("commande illisible : {e}"))
            .and_then(|cmd| self.apply(cmd).map_err(|e| e.to_string()));
        match result {
            Ok(_) => ServerEvent::State {
                snapshot: self.snapshot(),
            },
            Err(message) => ServerEvent::Error { message },
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn slide(label: &str) -> SlideData {
        SlideData {
            label: label.into(),
            lines: vec![format!("{label} …")],
            credits: String::new(),
        }
    }

    fn plan() -> Vec<PlanItem> {
        vec![
            PlanItem {
                title: "Entrée".into(),
                slides: vec![slide("R"), slide("C1")],
            },
            PlanItem {
                title: "Vide".into(),
                slides: vec![],
            },
            PlanItem {
                title: "Envoi".into(),
                slides: vec![slide("R")],
            },
        ]
    }

    fn loaded() -> Engine {
        let mut e = Engine::new();
        e.apply(Command::LoadPlan { items: plan() }).unwrap();
        e
    }

    #[test]
    fn charger_un_plan_place_le_curseur_au_debut() {
        let e = loaded();
        assert_eq!(e.snapshot().cursor, Some(Cursor { item: 0, slide: 0 }));
        assert_eq!(e.snapshot().next.unwrap().label, "C1");
    }

    #[test]
    fn suivant_traverse_les_chants_et_saute_les_vides() {
        let mut e = loaded();
        e.apply(Command::Next).unwrap();
        e.apply(Command::Next).unwrap();
        assert_eq!(e.snapshot().cursor, Some(Cursor { item: 2, slide: 0 }));
        assert!(e.snapshot().next.is_none());
        // En fin de plan, rien ne change.
        assert!(!e.apply(Command::Next).unwrap());
    }

    #[test]
    fn precedent_revient_a_la_derniere_diapositive_du_chant_precedent() {
        let mut e = loaded();
        e.apply(Command::Goto { item: 2, slide: 0 }).unwrap();
        e.apply(Command::Previous).unwrap();
        assert_eq!(e.snapshot().cursor, Some(Cursor { item: 0, slide: 1 }));
    }

    #[test]
    fn aller_a_une_position_inexistante_est_refuse() {
        let mut e = loaded();
        assert_eq!(
            e.apply(Command::Goto { item: 1, slide: 0 }),
            Err(EngineError::OutOfRange { item: 1, slide: 0 })
        );
    }

    #[test]
    fn la_version_n_avance_que_si_l_etat_change() {
        let mut e = loaded();
        let v = e.snapshot().version;
        e.apply(Command::Black { on: false }).unwrap();
        assert_eq!(e.snapshot().version, v);
        e.apply(Command::Black { on: true }).unwrap();
        assert_eq!(e.snapshot().version, v + 1);
        assert!(e.snapshot().black);
    }

    #[test]
    fn le_theme_est_borne_et_diffuse() {
        let mut e = loaded();
        e.apply(Command::SetTheme {
            id: "vitrail".into(),
            scale: 5.0,
        })
        .unwrap();
        let theme = e.snapshot().theme;
        assert_eq!(theme.id, "vitrail");
        assert_eq!(theme.scale, 2.0);
    }

    #[test]
    fn le_json_suit_le_protocole_typescript() {
        let mut e = Engine::new();
        let raw = serde_json::json!({
            "type": "loadPlan",
            "items": [{ "title": "Entrée", "slides": [{ "label": "Refrain", "lines": ["Il est né"], "credits": "" }] }]
        })
        .to_string();
        let ServerEvent::State { snapshot } = e.handle_json(&raw) else {
            panic!("état attendu")
        };
        assert_eq!(snapshot.current.unwrap().lines, vec!["Il est né"]);

        let event =
            serde_json::to_value(e.handle_json(r#"{"type":"goto","item":0,"slide":0}"#)).unwrap();
        assert_eq!(event["type"], "state");
        assert_eq!(event["snapshot"]["cursor"]["item"], 0);

        let ServerEvent::Error { message } = e.handle_json(r#"{"type":"sauter"}"#) else {
            panic!()
        };
        assert!(message.contains("illisible"));
    }
}
