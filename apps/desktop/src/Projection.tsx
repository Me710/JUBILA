import { SlideView } from "./SlideView";
import { useSnapshot } from "./useSnapshot";

/** Fenêtre plein écran sur la seconde sortie vidéo : n'affiche que la diapositive courante. */
export function Projection() {
  const snapshot = useSnapshot();
  return (
    <main className="projection" onDoubleClick={() => void document.documentElement.requestFullscreen?.()}>
      <SlideView slide={snapshot?.current ?? null} black={snapshot?.black ?? false} {...(snapshot && { theme: snapshot.theme })} />
    </main>
  );
}
