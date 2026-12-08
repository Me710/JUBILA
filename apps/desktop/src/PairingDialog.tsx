import { useEffect, useState } from "react";
import { renderSVG } from "uqr";
import { bridge, inTauri, type Pairing } from "./bridge";

/** Adresse de la télécommande sans le code : le QR seul ne suffit pas pour piloter. */
const baseUrl = (url: string) => url.split("?")[0]!;

/** Affiche le QR code et le code PIN pour relier le téléphone d'un choriste. */
export function PairingDialog({ onClose }: { onClose(): void }) {
  const [pairing, setPairing] = useState<Pairing | null>(null);
  const [relayError, setRelayError] = useState<string | undefined>();

  // Régie web : télécommande par Internet, via le relais.
  useEffect(() => {
    if (inTauri || !bridge.watchRelay) return;
    return bridge.watchRelay((p, error) => {
      setPairing(p);
      setRelayError(error);
    });
  }, []);

  useEffect(() => {
    if (!inTauri) return;
    let stop = false;
    // Le serveur local démarre avec l'application : on réessaie quelques instants.
    const poll = async (attempt: number) => {
      const p = await bridge.pairing();
      if (stop) return;
      if (p) setPairing(p);
      else if (attempt < 20) setTimeout(() => void poll(attempt + 1), 250);
    };
    void poll(0);
    return () => {
      stop = true;
    };
  }, []);

  return (
    <div className="modal-backdrop" role="dialog" aria-modal aria-label="Relier un téléphone" onClick={onClose} onKeyDown={(e) => e.key === "Escape" && onClose()}>
      <div className="modal pairing" onClick={(e) => e.stopPropagation()}>
        <header className="modal-head">
          <h2>Relier un téléphone</h2>
          <button className="icon" onClick={onClose} aria-label="Fermer" autoFocus>✕</button>
        </header>
        {pairing ? (
          <>
            <ol className="pair-steps">
              <li>
                <span className="step-n">1</span>
                <div>
                  <strong>Scannez ce code</strong> avec l'appareil photo du téléphone.
                  <span className="muted">
                    {inTauri ? " Le téléphone doit être sur le même Wi-Fi que cet ordinateur." : " Wi-Fi ou données mobiles, peu importe."}
                  </span>
                  {/* Le QR ne contient que l'adresse : le code d'accès se saisit à part. */}
                  <div className="qr" dangerouslySetInnerHTML={{ __html: renderSVG(baseUrl(pairing.url), { border: 2 }) }} />
                  <span className="muted">
                    Ou ouvrez <code>{baseUrl(pairing.url)}</code>
                  </span>
                </div>
              </li>
              <li>
                <span className="step-n">2</span>
                <div>
                  <strong>Entrez le code d'accès</strong> sur le téléphone :
                  <div className="pin big">{pairing.pin}</div>
                </div>
              </li>
            </ol>
            {pairing.remotes !== undefined && (
              <p className="hint remotes">
                {pairing.remotes === 0
                  ? "Aucun téléphone relié pour l'instant."
                  : `${pairing.remotes} téléphone${pairing.remotes > 1 ? "s" : ""} relié${pairing.remotes > 1 ? "s" : ""}.`}
              </p>
            )}
          </>
        ) : inTauri ? (
          <p className="hint">Démarrage du serveur local…</p>
        ) : relayError ? (
          <p className="hint">
            {relayError} Avec l'application de bureau, la télécommande passe par le Wi-Fi de l'église, sans Internet.
          </p>
        ) : (
          <p className="hint">Ouverture d'une salle sur le relais…</p>
        )}
      </div>
    </div>
  );
}
