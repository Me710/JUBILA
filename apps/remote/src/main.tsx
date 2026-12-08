import type { Command, Snapshot } from "@jubila/core";
import { StrictMode, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { type Connection, connect, initialPin, rememberPin, type Status } from "./connection";
import "./styles.css";

const STATUS_LABEL: Record<Status, string> = {
  connecting: "Connexion à la régie…",
  online: "Connecté",
  offline: "Reconnexion…",
  needPin: "Code PIN requis",
  badPin: "Code PIN incorrect",
};

function PinForm({ error, onSubmit }: { error: boolean; onSubmit(pin: string): void }) {
  const [pin, setPin] = useState("");
  return (
    <form
      className="pin-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (pin.length === 6) onSubmit(pin);
      }}
    >
      <h1>Jubila</h1>
      <p>Entrez le code d'accès à 6 chiffres affiché dans la régie, sous « Relier un téléphone ».</p>
      <input
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9]{6}"
        maxLength={6}
        value={pin}
        onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
        aria-label="Code PIN"
        autoFocus
      />
      {error && <p className="error">Ce code ne correspond pas. Vérifiez-le dans la régie.</p>}
      <button type="submit" disabled={pin.length !== 6}>Se connecter</button>
    </form>
  );
}

function Remote() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [status, setStatus] = useState<Status>("connecting");
  const [pin, setPin] = useState(initialPin);
  const conn = useRef<Connection | null>(null);
  const [planOpen, setPlanOpen] = useState(false);

  useEffect(() => {
    conn.current = connect(
      pin,
      (s) => setSnapshot((prev) => (prev && prev.version > s.version ? prev : s)),
      setStatus,
    );
    return () => conn.current?.close();
  }, [pin]);

  // Hooks avant tout retour anticipé : React exige le même ordre à chaque rendu.
  const send = (c: Command) => conn.current?.send(c);
  const swipe = useSwipe(
    () => send({ type: "next" }),
    () => send({ type: "previous" }),
  );
  useWakeLock(status === "online");

  if (status === "needPin" || status === "badPin") {
    return (
      <PinForm
        error={status === "badPin"}
        onSubmit={(p) => {
          rememberPin(p);
          setStatus("connecting");
          setPin(p);
        }}
      />
    );
  }

  const cursor = snapshot?.cursor ?? null;
  const items = snapshot?.items ?? [];
  const item = cursor ? items[cursor.item] : undefined;
  const nextInSong = !!(item && cursor && cursor.slide + 1 < item.labels.length);
  const nextSong = cursor && !nextInSong ? items[cursor.item + 1] : undefined;

  return (
    <main className="remote">
      <header className="bar">
        <span className={`pill ${status}`}>
          <span className="dot" aria-hidden />
          {STATUS_LABEL[status]}
        </span>
        {items.length > 0 && (
          <button className="plan-btn" onClick={() => setPlanOpen(true)} aria-label="Plan de la célébration">
            {cursor ? `Chant ${cursor.item + 1}/${items.length}` : `${items.length} chants`} ☰
          </button>
        )}
      </header>

      <section className="now" aria-live="polite" {...swipe}>
        <div className="title-row">
          <div className="song">{item?.title ?? "Aucun chant en cours"}</div>
          {item && cursor && (
            <div className="count">
              {cursor.slide + 1}/{item.labels.length}
            </div>
          )}
        </div>
        {item && cursor && (
          <div className="progress" aria-hidden>
            <span style={{ width: `${((cursor.slide + 1) / item.labels.length) * 100}%` }} />
          </div>
        )}
        <div className={`screen ${snapshot?.black ? "is-black" : ""}`}>
          {snapshot?.black ? (
            <span className="black-tag">Écran noir</span>
          ) : snapshot?.current ? (
            <div className="lines">{snapshot.current.lines.map((l, i) => <p key={i}>{l}</p>)}</div>
          ) : (
            <span className="placeholder">La régie n'a pas encore lancé de chant.</span>
          )}
        </div>
        {snapshot?.current && <div className="label">{snapshot.current.label}</div>}
      </section>

      {(snapshot?.next || nextSong) && (
        <section className="next">
          <span className="kicker">{nextInSong ? `À suivre · ${snapshot?.next?.label ?? ""}` : `Chant suivant · ${nextSong?.title ?? ""}`}</span>
          {snapshot?.next && <p>{snapshot.next.lines[0]}</p>}
        </section>
      )}

      {item && cursor && (
        <nav className="sections" aria-label="Diapositives du chant">
          {item.labels.map((label, slide) => (
            <button key={slide} className={slide === cursor.slide ? "on" : ""} onClick={() => send({ type: "goto", item: cursor.item, slide })}>
              {label}
            </button>
          ))}
        </nav>
      )}

      <footer className="pad">
        <button className="prev" onClick={() => send({ type: "previous" })} aria-label="Précédent">
          ←
        </button>
        <button className="nextbtn" onClick={() => send({ type: "next" })}>
          Suivant
          {snapshot?.next && <small>{nextInSong ? snapshot.next.label : nextSong?.title}</small>}
        </button>
        <button
          className={snapshot?.black ? "black on" : "black"}
          aria-pressed={!!snapshot?.black}
          onClick={() => send({ type: "black", on: !snapshot?.black })}
        >
          {snapshot?.black ? "Rallumer" : "Noir"}
        </button>
      </footer>

      {planOpen && (
        <div className="sheet-backdrop" onClick={() => setPlanOpen(false)}>
          <div className="sheet" role="dialog" aria-label="Plan de la célébration" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-head">
              <strong>Plan de la célébration</strong>
              <button onClick={() => setPlanOpen(false)} aria-label="Fermer">✕</button>
            </div>
            <ol>
              {items.map((it, i) => (
                <li key={i}>
                  <button
                    className={cursor?.item === i ? "on" : ""}
                    disabled={it.labels.length === 0}
                    onClick={() => {
                      send({ type: "goto", item: i, slide: 0 });
                      setPlanOpen(false);
                    }}
                  >
                    <span className="n">{i + 1}</span>
                    <span>{it.title}</span>
                  </button>
                </li>
              ))}
            </ol>
            <button
              className="change-pin"
              onClick={() => {
                rememberPin("");
                setPlanOpen(false);
                setStatus("needPin");
                setPin("");
              }}
            >
              Changer de code d'accès
            </button>
          </div>
        </div>
      )}
    </main>
  );
}

/** Glisser vers la gauche : suivant ; vers la droite : précédent. */
function useSwipe(onLeft: () => void, onRight: () => void) {
  const start = useRef<{ x: number; y: number } | null>(null);
  return {
    onTouchStart: (e: React.TouchEvent) => {
      const t = e.touches[0];
      start.current = t ? { x: t.clientX, y: t.clientY } : null;
    },
    onTouchEnd: (e: React.TouchEvent) => {
      const t = e.changedTouches[0];
      const s = start.current;
      start.current = null;
      if (!t || !s) return;
      const dx = t.clientX - s.x;
      if (Math.abs(dx) > 60 && Math.abs(dx) > 2 * Math.abs(t.clientY - s.y)) (dx < 0 ? onLeft : onRight)();
    },
  };
}

/** Garde l'écran du téléphone allumé pendant la célébration. */
function useWakeLock(active: boolean) {
  useEffect(() => {
    if (!active || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let cancelled = false;
    const take = () =>
      navigator.wakeLock
        .request("screen")
        .then((l) => (cancelled ? void l.release() : (lock = l)))
        .catch(() => {});
    void take();
    const again = () => document.visibilityState === "visible" && void take();
    document.addEventListener("visibilitychange", again);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", again);
      void lock?.release();
    };
  }, [active]);
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Remote />
  </StrictMode>,
);
