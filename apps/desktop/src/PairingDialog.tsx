import { useEffect, useState } from "react";
import { bridge, inTauri, type Pairing } from "./bridge";

/** Affiche le QR code et le code PIN pour relier le téléphone d'un choriste. */
export function PairingDialog({ onClose }: { onClose(): void }) {
  const [pairing, setPairing] = useState<Pairing | null>(null);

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
            {/* SVG produit par le serveur local de la régie (crate qrcode), pas par un tiers. */}
            <div className="qr" dangerouslySetInnerHTML={{ __html: pairing.qrSvg }} />
            <ol className="steps">
              <li>Connectez le téléphone au même Wi-Fi que cet ordinateur.</li>
              <li>Scannez le code avec l'appareil photo.</li>
              <li>
                Ou ouvrez <code>{pairing.url.split("?")[0]}</code> et saisissez le code <strong className="pin">{pairing.pin}</strong>
              </li>
            </ol>
          </>
        ) : inTauri ? (
          <p className="hint">Démarrage du serveur local…</p>
        ) : (
          <p className="hint">
            La télécommande fonctionne avec l'application de bureau, qui embarque le serveur local.
            Pour l'essayer sans elle : <code>cargo run -p jubila-server</code>, puis ouvrez l'adresse affichée sur un téléphone.
          </p>
        )}
      </div>
    </div>
  );
}
