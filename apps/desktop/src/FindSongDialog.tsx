import {
  lrclibSearchUrl,
  lrclibText,
  lrclibUsable,
  type LrclibTrack,
  songFromLrclib,
  songFromText,
  type Song,
} from "@jubila/core";
import { type FormEvent, useEffect, useRef, useState } from "react";

interface Props {
  initialQuery: string;
  /** Brouillon prêt à relire dans l'éditeur. */
  onPick(song: Song): void;
  onClose(): void;
}

type Tab = "online" | "paste";
type State =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "done"; tracks: LrclibTrack[] }
  | { kind: "error"; message: string };

const webSearch = (q: string) => `https://duckduckgo.com/?q=${encodeURIComponent(`${q} paroles`)}`;

/**
 * Trouver un chant absent de la bibliothèque : recherche dans LRCLIB, ou
 * paroles copiées depuis n'importe quel site. Le résultat s'ouvre dans
 * l'éditeur et reste dans la bibliothèque locale.
 */
export function FindSongDialog({ initialQuery, onPick, onClose }: Props) {
  const [tab, setTab] = useState<Tab>("online");
  const [query, setQuery] = useState(initialQuery);
  const [state, setState] = useState<State>({ kind: "idle" });
  const [title, setTitle] = useState(initialQuery);
  const [text, setText] = useState("");
  const [source, setSource] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  const search = async (q: string) => {
    if (!q.trim()) return;
    setState({ kind: "loading" });
    try {
      const res = await fetch(lrclibSearchUrl(q));
      if (!res.ok) throw new Error(res.status === 503 ? "Service occupé, réessayez dans un instant." : `Erreur ${res.status}`);
      const tracks = ((await res.json()) as LrclibTrack[]).filter(lrclibUsable).slice(0, 25);
      setState({ kind: "done", tracks });
    } catch (e) {
      const offline = typeof navigator !== "undefined" && !navigator.onLine;
      setState({
        kind: "error",
        message: offline ? "Pas de connexion Internet." : e instanceof Error && e.message.startsWith("Erreur") ? e.message : "Recherche impossible pour l'instant.",
      });
    }
  };

  useEffect(() => {
    inputRef.current?.focus();
    if (initialQuery.trim()) void search(initialQuery);
    // Recherche initiale seulement.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const submitOnline = (e: FormEvent) => {
    e.preventDefault();
    void search(query);
  };

  const submitPaste = (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !text.trim()) return;
    onPick(songFromText({ title, text, ...(source.trim() && { source: source.trim() }) }));
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal aria-label="Trouver un chant" onKeyDown={(e) => e.key === "Escape" && onClose()}>
      <div className="modal find">
        <header className="modal-head">
          <h2>Trouver un chant</h2>
          <button className="link" onClick={onClose} aria-label="Fermer">×</button>
        </header>
        <div className="tabs" role="tablist">
          <button role="tab" aria-selected={tab === "online"} className={tab === "online" ? "on" : ""} onClick={() => setTab("online")}>
            Chercher en ligne
          </button>
          <button role="tab" aria-selected={tab === "paste"} className={tab === "paste" ? "on" : ""} onClick={() => setTab("paste")}>
            Coller des paroles
          </button>
        </div>

        {tab === "online" ? (
          <>
            <form className="find-bar" onSubmit={submitOnline}>
              <input ref={inputRef} className="search" type="search" placeholder="Titre, interprète ou bribe de paroles" value={query} onChange={(e) => setQuery(e.target.value)} />
              <button className="btn" type="submit">Chercher</button>
            </form>
            <div className="find-results">
              {state.kind === "loading" && <p className="hint">Recherche…</p>}
              {state.kind === "error" && <p className="hint warn">{state.message}</p>}
              {state.kind === "done" && state.tracks.length === 0 && (
                <p className="hint">
                  Rien trouvé dans LRCLIB. Les chants liturgiques y sont rares :{" "}
                  <a href={webSearch(query)} target="_blank" rel="noreferrer">cherchez sur le Web</a>, copiez les paroles, puis{" "}
                  <button className="link" onClick={() => setTab("paste")}>collez-les ici</button>.
                </p>
              )}
              {state.kind === "done" &&
                state.tracks.map((t) => (
                  <button key={t.id} className="find-row" onClick={() => onPick(songFromLrclib(t))}>
                    <strong>{t.trackName}</strong>
                    <span className="muted">{[t.artistName, t.albumName].filter(Boolean).join(" · ")}</span>
                    <span className="excerpt">{lrclibText(t).split("\n").filter(Boolean).slice(0, 2).join(" / ")}</span>
                  </button>
                ))}
            </div>
            <p className="fine">
              Source : <a href="https://lrclib.net" target="_blank" rel="noreferrer">LRCLIB</a>, base de paroles collaborative. Le chant importé reste dans votre
              bibliothèque, sur cet appareil ; sa source est notée dans les crédits. Pour projeter un chant protégé en public, il faut une licence (SECLI, CCLI, One License).
            </p>
          </>
        ) : (
          <form className="paste-form" onSubmit={submitPaste}>
            <label>
              Titre
              <input value={title} onChange={(e) => setTitle(e.target.value)} required />
            </label>
            <label>
              Paroles <span className="muted">(un paragraphe par couplet ; un paragraphe répété devient le refrain)</span>
              <textarea value={text} onChange={(e) => setText(e.target.value)} rows={12} required lang="fr" />
            </label>
            <label>
              Source <span className="muted">(site ou recueil, facultatif)</span>
              <input value={source} onChange={(e) => setSource(e.target.value)} placeholder="https://…" />
            </label>
            <div className="modal-actions">
              <a href={webSearch(title || query)} target="_blank" rel="noreferrer">Chercher les paroles sur le Web ↗</a>
              <button className="btn" type="submit" disabled={!title.trim() || !text.trim()}>Relire et enregistrer</button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
