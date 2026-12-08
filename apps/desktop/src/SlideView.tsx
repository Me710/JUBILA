import type { SlideData, Theme } from "@jubila/core";
import type { CSSProperties } from "react";

interface Props {
  slide: SlideData | null;
  black: boolean;
  theme?: Theme;
  /** Aperçu réduit dans la régie (police proportionnelle au cadre). */
  compact?: boolean;
}

const DEFAULT_THEME: Theme = { id: "classique", scale: 1 };

/** Rendu d'une diapositive, identique dans l'aperçu et sur l'écran de projection. */
export function SlideView({ slide, black, theme = DEFAULT_THEME, compact = false }: Props) {
  return (
    <div
      className={`slide ${compact ? "compact" : ""} ${black ? "black" : ""}`}
      data-theme={theme.id}
      style={{ "--scale": theme.scale } as CSSProperties}
    >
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
