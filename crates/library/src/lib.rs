//! Bibliothèque de chants de Jubila.
//!
//! Chaque chant est stocké tel quel (JSON du modèle `Song` de `packages/core`),
//! et indexé dans une table FTS5 à trigrammes. La requête est découpée en
//! trigrammes reliés par OR : un chant qui partage le plus de trigrammes avec
//! la requête remonte en tête, ce qui tolère accents oubliés et fautes de frappe.

use rusqlite::{params, Connection, OptionalExtension};
use serde::Deserialize;
use std::path::Path;
use unicode_normalization::UnicodeNormalization;

#[derive(Debug)]
pub enum LibraryError {
    Sql(rusqlite::Error),
    /// Le JSON ne décrit pas un chant valide.
    InvalidSong(String),
}

impl std::fmt::Display for LibraryError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Sql(e) => write!(f, "base de données : {e}"),
            Self::InvalidSong(e) => write!(f, "chant invalide : {e}"),
        }
    }
}

impl std::error::Error for LibraryError {}

impl From<rusqlite::Error> for LibraryError {
    fn from(e: rusqlite::Error) -> Self {
        Self::Sql(e)
    }
}

pub type Result<T> = std::result::Result<T, LibraryError>;

/// Champs du chant utiles à l'indexation ; le reste du JSON est conservé intact.
#[derive(Debug, Deserialize)]
struct IndexedSong {
    id: String,
    title: String,
    #[serde(default)]
    aka: Vec<String>,
    #[serde(default)]
    revision: i64,
    #[serde(default)]
    sections: Vec<IndexedSection>,
}

#[derive(Debug, Deserialize)]
struct IndexedSection {
    #[serde(default)]
    slides: Vec<Vec<String>>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct SearchHit {
    pub id: String,
    /// Plus le score est élevé, meilleure est la correspondance.
    pub score: f64,
}

/// Minuscules, sans accents ni ponctuation : « Ô Cœur ! » devient « o coeur ».
pub fn normalize(text: &str) -> String {
    let mut folded = String::with_capacity(text.len());
    for c in text.nfd() {
        match c {
            'œ' | 'Œ' => folded.push_str("oe"),
            'æ' | 'Æ' => folded.push_str("ae"),
            c if unicode_normalization::char::is_combining_mark(c) => {}
            c => folded.extend(c.to_lowercase()),
        }
    }
    folded
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| !w.is_empty())
        .collect::<Vec<_>>()
        .join(" ")
}

/// Trigrammes distincts d'un texte normalisé, mot par mot.
fn trigrams(text: &str) -> Vec<String> {
    let mut grams: Vec<String> = Vec::new();
    for word in normalize(text).split(' ') {
        let chars: Vec<char> = word.chars().collect();
        for window in chars.windows(3) {
            let gram: String = window.iter().collect();
            if !grams.contains(&gram) {
                grams.push(gram);
            }
        }
    }
    grams
}

/// Part minimale des trigrammes de la requête qu'un chant doit contenir.
const MIN_COVERAGE: f64 = 0.5;
pub struct Library {
    conn: Connection,
}

impl Library {
    pub fn open(path: impl AsRef<Path>) -> Result<Self> {
        Self::init(Connection::open(path)?)
    }

    pub fn open_in_memory() -> Result<Self> {
        Self::init(Connection::open_in_memory()?)
    }

    fn init(conn: Connection) -> Result<Self> {
        conn.execute_batch(
            "PRAGMA journal_mode = WAL;
             CREATE TABLE IF NOT EXISTS songs (
                 id TEXT PRIMARY KEY,
                 title TEXT NOT NULL,
                 revision INTEGER NOT NULL DEFAULT 1,
                 json TEXT NOT NULL,
                 updated_at INTEGER NOT NULL DEFAULT (unixepoch())
             );
             CREATE VIRTUAL TABLE IF NOT EXISTS songs_fts USING fts5(
                 id UNINDEXED, title, lyrics, tokenize = 'trigram'
             );",
        )?;
        Ok(Self { conn })
    }

    /// Ajoute ou remplace un chant. Renvoie son identifiant.
    pub fn upsert(&self, json: &str) -> Result<String> {
        let song: IndexedSong =
            serde_json::from_str(json).map_err(|e| LibraryError::InvalidSong(e.to_string()))?;
        if song.id.trim().is_empty() || song.title.trim().is_empty() {
            return Err(LibraryError::InvalidSong(
                "identifiant ou titre manquant".into(),
            ));
        }
        let titles = normalize(
            &std::iter::once(song.title.as_str())
                .chain(song.aka.iter().map(String::as_str))
                .collect::<Vec<_>>()
                .join(" | "),
        );
        let lyrics = normalize(
            &song
                .sections
                .iter()
                .flat_map(|s| s.slides.iter().flatten())
                .map(String::as_str)
                .collect::<Vec<_>>()
                .join("\n"),
        );
        let tx = self.conn.unchecked_transaction()?;
        tx.execute(
            "INSERT INTO songs (id, title, revision, json, updated_at)
             VALUES (?1, ?2, ?3, ?4, unixepoch())
             ON CONFLICT(id) DO UPDATE SET title = ?2, revision = ?3, json = ?4, updated_at = unixepoch()",
            params![song.id, song.title, song.revision.max(1), json],
        )?;
        tx.execute("DELETE FROM songs_fts WHERE id = ?1", params![song.id])?;
        tx.execute(
            "INSERT INTO songs_fts (id, title, lyrics) VALUES (?1, ?2, ?3)",
            params![song.id, titles, lyrics],
        )?;
        tx.commit()?;
        Ok(song.id)
    }

    pub fn get(&self, id: &str) -> Result<Option<String>> {
        Ok(self
            .conn
            .query_row("SELECT json FROM songs WHERE id = ?1", params![id], |r| {
                r.get(0)
            })
            .optional()?)
    }

    /// Tous les chants, triés par titre.
    pub fn list(&self) -> Result<Vec<String>> {
        let mut stmt = self
            .conn
            .prepare("SELECT json FROM songs ORDER BY title COLLATE NOCASE")?;
        let rows = stmt.query_map([], |r| r.get(0))?;
        Ok(rows.collect::<rusqlite::Result<Vec<String>>>()?)
    }

    pub fn count(&self) -> Result<usize> {
        let n: i64 = self
            .conn
            .query_row("SELECT count(*) FROM songs", [], |r| r.get(0))?;
        Ok(n as usize)
    }

    pub fn remove(&self, id: &str) -> Result<bool> {
        let tx = self.conn.unchecked_transaction()?;
        let n = tx.execute("DELETE FROM songs WHERE id = ?1", params![id])?;
        tx.execute("DELETE FROM songs_fts WHERE id = ?1", params![id])?;
        tx.commit()?;
        Ok(n > 0)
    }

    /// Ajoute les chants fournis seulement s'ils sont absents (catalogue livré avec l'app).
    pub fn seed(&self, songs: &[String]) -> Result<usize> {
        let mut added = 0;
        for json in songs {
            let song: IndexedSong =
                serde_json::from_str(json).map_err(|e| LibraryError::InvalidSong(e.to_string()))?;
            if self.get(&song.id)?.is_none() {
                self.upsert(json)?;
                added += 1;
            }
        }
        Ok(added)
    }

    /// Recherche tolérante sur le titre et les paroles.
    ///
    /// FTS5 présélectionne les chants qui partagent au moins un trigramme avec
    /// la requête ; on garde ceux qui en couvrent au moins la moitié, classés
    /// par couverture (titre favorisé), puis par BM25.
    pub fn search(&self, query: &str, limit: usize) -> Result<Vec<SearchHit>> {
        let grams = trigrams(query);
        if grams.is_empty() {
            return Ok(Vec::new());
        }
        let fts = grams
            .iter()
            .map(|g| format!("\"{g}\""))
            .collect::<Vec<_>>()
            .join(" OR ");
        let mut stmt = self.conn.prepare(
            "SELECT id, title, lyrics, bm25(songs_fts, 0.0, 3.0, 1.0)
             FROM songs_fts WHERE songs_fts MATCH ?1
             ORDER BY rank LIMIT ?2",
        )?;
        let candidates = stmt.query_map(params![fts, (limit.max(10) * 10) as i64], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, f64>(3)?,
            ))
        })?;
        let coverage = |text: &str| {
            grams.iter().filter(|g| text.contains(g.as_str())).count() as f64 / grams.len() as f64
        };
        let mut hits = Vec::new();
        for row in candidates {
            let (id, title, lyrics, bm25) = row?;
            // Même pondération que la recherche TypeScript : titre 1, paroles 0,85.
            let cover = coverage(&title).max(coverage(&lyrics) * 0.85);
            if cover >= MIN_COVERAGE * 0.85 {
                // bm25 est négatif (plus bas = meilleur) : il départage à couverture égale.
                hits.push(SearchHit {
                    id,
                    score: cover - bm25 * 1e-6,
                });
            }
        }
        hits.sort_by(|a, b| b.score.total_cmp(&a.score));
        hits.truncate(limit);
        Ok(hits)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn song(id: &str, title: &str, lines: &[&str]) -> String {
        serde_json::json!({
            "id": id, "title": title, "aka": [], "revision": 1,
            "credits": { "lyricists": [], "composers": [] },
            "themes": [], "moments": [], "order": ["V1"],
            "sections": [{ "id": "V1", "kind": "verse", "slides": [lines] }]
        })
        .to_string()
    }

    fn library() -> Library {
        let lib = Library::open_in_memory().unwrap();
        lib.upsert(&song(
            "anges",
            "Les anges dans nos campagnes",
            &[
                "Ont entonné l'hymne des cieux",
                "Et l'écho de nos montagnes",
            ],
        ))
        .unwrap();
        lib.upsert(&song(
            "minuit",
            "Minuit, chrétiens",
            &["Peuple, à genoux, attends ta délivrance"],
        ))
        .unwrap();
        lib.upsert(&song(
            "veni",
            "Veni Creator Spiritus",
            &["Mentes tuorum visita"],
        ))
        .unwrap();
        lib
    }

    #[test]
    fn normalise_accents_casse_et_ponctuation() {
        assert_eq!(
            normalize("Ô Cœur de Jésus, qu’il est BEAU !"),
            "o coeur de jesus qu il est beau"
        );
    }

    #[test]
    fn trouve_par_bribe_de_paroles_sans_accents() {
        let hits = library().search("echo de nos montagnes", 5).unwrap();
        assert_eq!(hits[0].id, "anges");
    }

    #[test]
    fn tolere_une_faute_de_frappe() {
        let hits = library().search("peuple a genous", 5).unwrap();
        assert_eq!(hits[0].id, "minuit");
    }

    #[test]
    fn le_titre_pese_plus_que_les_paroles() {
        let lib = library();
        lib.upsert(&song("autre", "Cantique", &["Les anges chantent"]))
            .unwrap();
        assert_eq!(lib.search("les anges", 5).unwrap()[0].id, "anges");
    }

    #[test]
    fn requete_trop_courte_ou_vide() {
        assert!(library().search("à", 5).unwrap().is_empty());
        assert!(library().search("   ", 5).unwrap().is_empty());
    }

    #[test]
    fn mise_a_jour_reindexe_et_suppression_nettoie() {
        let lib = library();
        lib.upsert(&song(
            "veni",
            "Veni Creator Spiritus",
            &["Accende lumen sensibus"],
        ))
        .unwrap();
        assert!(lib
            .search("mentes tuorum", 5)
            .unwrap()
            .iter()
            .all(|h| h.id != "veni"));
        assert_eq!(lib.search("accende lumen", 5).unwrap()[0].id, "veni");
        assert!(lib.remove("veni").unwrap());
        assert!(lib.search("accende lumen", 5).unwrap().is_empty());
        assert_eq!(lib.count().unwrap(), 2);
    }

    #[test]
    fn seed_n_ecrase_pas_les_chants_existants() {
        let lib = library();
        let added = lib
            .seed(&[
                song("minuit", "Autre titre", &["x"]),
                song("neuf", "Nouveau chant", &["y"]),
            ])
            .unwrap();
        assert_eq!(added, 1);
        assert!(lib
            .get("minuit")
            .unwrap()
            .unwrap()
            .contains("Minuit, chrétiens"));
    }

    #[test]
    fn refuse_un_chant_sans_titre() {
        let lib = Library::open_in_memory().unwrap();
        assert!(matches!(
            lib.upsert(r#"{"id":"x","title":" "}"#),
            Err(LibraryError::InvalidSong(_))
        ));
    }

    #[test]
    fn persiste_sur_disque() {
        let dir = std::env::temp_dir().join(format!("jubila-test-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("bibliotheque.sqlite");
        Library::open(&path)
            .unwrap()
            .upsert(&song("a", "Alléluia", &["Alléluia"]))
            .unwrap();
        let reopened = Library::open(&path).unwrap();
        assert_eq!(reopened.count().unwrap(), 1);
        assert_eq!(reopened.search("alleluia", 5).unwrap()[0].id, "a");
        std::fs::remove_dir_all(dir).ok();
    }
}
