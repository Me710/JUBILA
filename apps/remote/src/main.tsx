import type { Snapshot } from "@jubila/core";
import { StrictMode, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { type Connection, connect, initialPin, rememberPin, type Status } from "./connection";
import "./styles.css";

const STATUS_LABEL: Record<Status, string> = {
  connecting: "Connexion à la régie…",
  online: "Connecté",
  offline: "Régie injoignable, nouvelle tentative…",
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
      <p>Saisissez le code à 6 chiffres affiché dans la régie, sous « Relier un téléphone ».</p>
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

  useEffect(() => {
    conn.current = connect(
      pin,
      (s) => setSnapshot((prev) => (prev && prev.version > s.version ? prev : s)),
      setStatus,
    );
    return () => conn.current?.close();
  }, [pin]);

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

  const cursor = snapshot?.cursor;
  const item = cursor ? snapshot.items[cursor.item] : undefined;

  return (
    <main className="remote">
      <header>
        <span className={`dot ${status}`} aria-hidden />
        <span className="status">{STATUS_LABEL[status]}</span>
      </header>

      <section className="now" aria-live="polite">
        <div className="song">{item?.title ?? "Aucun chant en cours"}</div>
        <div className="label">{snapshot?.current?.label ?? ""}</div>
        <div className="lines">{snapshot?.current?.lines.map((l, i) => <p key={i}>{l}</p>)}</div>
      </section>

      {snapshot?.next && (
        <section className="next">
          <span>À suivre · {snapshot.next.label}</span>
          <p>{snapshot.next.lines[0]}</p>
        </section>
      )}

      {item && cursor && (
        <nav className="sections" aria-label="Sections du chant">
          {item.labels.map((label, slide) => (
            <button
              key={slide}
              className={slide === cursor.slide ? "on" : ""}
              onClick={() => conn.current?.send({ type: "goto", item: cursor.item, slide })}
            >
              {label}
            </button>
          ))}
        </nav>
      )}

      <footer className="pad">
        <button className="prev" onClick={() => conn.current?.send({ type: "previous" })} aria-label="Précédent">←</button>
        <button className="nextbtn" onClick={() => conn.current?.send({ type: "next" })}>Suivant</button>
        <button
          className={snapshot?.black ? "black on" : "black"}
          onClick={() => conn.current?.send({ type: "black", on: !snapshot?.black })}
        >
          {snapshot?.black ? "Rallumer" : "Noir"}
        </button>
      </footer>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Remote />
  </StrictMode>,
);
