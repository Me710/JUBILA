import {
  buildSlides,
  LITURGICAL_MOMENTS,
  type LiturgicalMoment,
  parsePlainLyrics,
  sectionsToLyrics,
  slugify,
  type Song,
} from "@jubila/core";
import { useEffect, useMemo, useRef, useState } from "react";
import { MOMENT_LABELS } from "./moments";
import { SlideView } from "./SlideView";

interface Props {
  /** Chant à modifier, ou `null` pour un nouveau chant. */
  song: Song | null;
  existingIds: Set<string>;
  onSave(song: Song): void;
  onDelete?(id: string): void;
  onClose(): void;
  /** Le chant fourni est un brouillon (import, recherche) : il sera créé, pas modifié. */
  isNew?: boolean;
}

const list = (value: string) =>
  value
    .split(/[,;]/)
    .map((v) => v.trim())
    .filter(Boolean);

const LYRICS_HELP = "[C] refrain · [V1] couplet 1 · [B] pont · || nouvelle diapositive · ;note pour les musiciens";

const EMPTY_LYRICS = "[C]\n\n[V1]\n";

/** Éditeur de chant : métadonnées, crédits, paroles en texte libre et aperçu en direct. */
export function SongEditor({ song, existingIds, onSave, onDelete, onClose, isNew = false }: Props) {
  const existing = song !== null && !isNew;
  const [title, setTitle] = useState(song?.title ?? "");
  const [aka, setAka] = useState(song?.aka.join(", ") ?? "");
  const [lyricists, setLyricists] = useState(song?.credits.lyricists.join(", ") ?? "");
  const [composers, setComposers] = useState(song?.credits.composers.join(", ") ?? "");
  const [publisher, setPublisher] = useState(song?.credits.publisher ?? "");
  const [copyright, setCopyright] = useState(song?.credits.copyright ?? "");
  const [secli, setSecli] = useState(song?.credits.secli ?? "");
  const [key, setKey] = useState(song?.key ?? "");
  const [moments, setMoments] = useState<LiturgicalMoment[]>(song?.moments ?? []);
  const [order, setOrder] = useState(song?.order.join(" ") ?? "");
  const [lyrics, setLyrics] = useState(song ? sectionsToLyrics(song.sections) : EMPTY_LYRICS);
  const [previewIndex, setPreviewIndex] = useState(0);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const titleRef = useRef<HTMLInputElement>(null);

  useEffect(() => titleRef.current?.focus(), []);

  const sections = useMemo(() => parsePlainLyrics(lyrics), [lyrics]);
  const orderIds = order.split(/\s+/).filter(Boolean);
  const unknown = orderIds.filter((id) => !sections.some((s) => s.id === id));

  const draft: Song = useMemo(() => {
    const credits: Song["credits"] = {
      ...song?.credits,
      lyricists: list(lyricists),
      composers: list(composers),
    };
    // Champs vides = champ absent, pour garder le JSON propre.
    for (const [field, value] of [
      ["publisher", publisher],
      ["copyright", copyright],
      ["secli", secli],
    ] as const) {
      if (value.trim()) credits[field] = value.trim();
      else delete credits[field];
    }
    let id = existing ? song.id : slugify(title || "chant");
    if (!existing) for (let n = 2; existingIds.has(id); n++) id = `${slugify(title || "chant")}-${n}`;
    return {
      id,
      title: title.trim(),
      aka: list(aka),
      credits,
      ...(key.trim() && { key: key.trim() }),
      ...(song?.language && { language: song.language }),
      themes: song?.themes ?? [],
      moments,
      sections,
      order: orderIds.filter((id) => !unknown.includes(id)),
      revision: (song?.revision ?? 0) + 1,
    };
  }, [song, existing, existingIds, title, aka, lyricists, composers, publisher, copyright, secli, key, moments, sections, orderIds.join(" "), unknown.join(" ")]);

  const slides = useMemo(() => buildSlides(draft), [draft]);
  const preview = slides[Math.min(previewIndex, slides.length - 1)] ?? null;
  const canSave = draft.title.length > 0 && sections.length > 0;

  const toggleMoment = (m: LiturgicalMoment) =>
    setMoments((ms) => (ms.includes(m) ? ms.filter((x) => x !== m) : [...ms, m]));

  return (
    <div className="modal-backdrop" role="dialog" aria-modal aria-label={existing ? "Modifier le chant" : "Nouveau chant"} onKeyDown={(e) => e.key === "Escape" && onClose()}>
      <form
        className="modal editor"
        onSubmit={(e) => {
          e.preventDefault();
          if (canSave) onSave(draft);
        }}
      >
        <header className="modal-head">
          <h2>{existing ? "Modifier le chant" : "Nouveau chant"}</h2>
          <button type="button" className="icon" onClick={onClose} aria-label="Fermer">✕</button>
        </header>

        <div className="editor-grid">
          <div className="editor-fields">
            <label className="field wide">
              <span>Titre</span>
              <input ref={titleRef} value={title} onChange={(e) => setTitle(e.target.value)} required />
            </label>
            <label className="field wide">
              <span>Autres titres</span>
              <input value={aka} onChange={(e) => setAka(e.target.value)} placeholder="Incipit, titre latin… séparés par des virgules" />
            </label>
            <label className="field">
              <span>Paroles</span>
              <input value={lyricists} onChange={(e) => setLyricists(e.target.value)} />
            </label>
            <label className="field">
              <span>Musique</span>
              <input value={composers} onChange={(e) => setComposers(e.target.value)} />
            </label>
            <label className="field">
              <span>Éditeur</span>
              <input value={publisher} onChange={(e) => setPublisher(e.target.value)} />
            </label>
            <label className="field">
              <span>Cote SECLI</span>
              <input value={secli} onChange={(e) => setSecli(e.target.value)} placeholder="ex. A 12-34" />
            </label>
            <label className="field">
              <span>Mention de copyright</span>
              <input value={copyright} onChange={(e) => setCopyright(e.target.value)} />
            </label>
            <label className="field">
              <span>Tonalité</span>
              <input value={key} onChange={(e) => setKey(e.target.value)} placeholder="ex. G" />
            </label>

            <fieldset className="field wide">
              <legend>Moments de la célébration</legend>
              <div className="chips">
                {LITURGICAL_MOMENTS.map((m) => (
                  <button type="button" key={m} className={moments.includes(m) ? "chip on" : "chip"} onClick={() => toggleMoment(m)}>
                    {MOMENT_LABELS[m]}
                  </button>
                ))}
              </div>
            </fieldset>

            <label className="field wide">
              <span>Texte</span>
              <textarea value={lyrics} onChange={(e) => setLyrics(e.target.value)} rows={14} spellCheck lang="fr" />
              <small>{LYRICS_HELP}</small>
            </label>
            <label className="field wide">
              <span>Ordre de présentation</span>
              <input value={order} onChange={(e) => setOrder(e.target.value)} placeholder={sections.map((s) => s.id).join(" ") || "C V1 C V2 C"} />
              {unknown.length > 0 ? (
                <small className="warn">Sections inconnues ignorées : {unknown.join(", ")}</small>
              ) : (
                <small>Vide = ordre d'apparition. Une section peut revenir plusieurs fois.</small>
              )}
            </label>
          </div>

          <aside className="editor-preview">
            <div className="preview">
              <SlideView slide={preview} black={false} compact />
            </div>
            <div className="chips">
              {slides.map((s) => (
                <button type="button" key={s.index} className={s.index === preview?.index ? "chip on" : "chip"} onClick={() => setPreviewIndex(s.index)}>
                  {s.label}
                </button>
              ))}
            </div>
            <p className="hint">{slides.length} diapositive{slides.length > 1 ? "s" : ""}</p>
          </aside>
        </div>

        <footer className="modal-foot">
          {existing && onDelete && (
            <button
              type="button"
              className={confirmDelete ? "btn danger" : "btn ghost danger-text"}
              onClick={() => (confirmDelete ? onDelete(song.id) : setConfirmDelete(true))}
              onBlur={() => setConfirmDelete(false)}
            >
              {confirmDelete ? "Confirmer la suppression" : "Supprimer"}
            </button>
          )}
          <span className="spacer" />
          <button type="button" className="btn ghost" onClick={onClose}>Annuler</button>
          <button type="submit" className="btn primary" disabled={!canSave}>Enregistrer</button>
        </footer>
      </form>
    </div>
  );
}
