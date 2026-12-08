import type { Snapshot } from "@cantique/core";
import { StrictMode, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { type Connection, connect, type Status } from "./connection";
import "./styles.css";

const STATUS_LABEL: Record<Status, string> = {
  connecting: "Connexion à la régie…",
  online: "Connecté",
  offline: "Régie injoignable, nouvelle tentative…",
};

function Remote() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [status, setStatus] = useState<Status>("connecting");
  const conn = useRef<Connection | null>(null);

  useEffect(() => {
    conn.current = connect(
      (s) => setSnapshot((prev) => (prev && prev.version > s.version ? prev : s)),
      setStatus,
    );
    return () => conn.current?.close();
  }, []);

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
