import type { SlideData } from "@cantique/core";

interface Props {
  slide: SlideData | null;
  black: boolean;
  /** Aperçu réduit dans la régie (police proportionnelle au cadre). */
  compact?: boolean;
}

/** Rendu d'une diapositive, identique dans l'aperçu et sur l'écran de projection. */
export function SlideView({ slide, black, compact = false }: Props) {
  return (
    <div className={`slide ${compact ? "compact" : ""} ${black ? "black" : ""}`}>
      {!black && slide && (
        <>
          <div className="slide-lines">
            {slide.lines.map((line, i) => (
              <p key={i}>{line}</p>
            ))}
          </div>
          {slide.credits && <footer className="slide-credits">{slide.credits}</footer>}
        </>
      )}
    </div>
  );
}
