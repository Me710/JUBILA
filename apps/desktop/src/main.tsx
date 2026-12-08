import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Projection } from "./Projection";
import { Regie } from "./Regie";
import "./styles.css";

// Une seule application, deux vues : la régie et la fenêtre de projection (#/projection).
const isProjection = window.location.hash.startsWith("#/projection");
document.body.dataset.view = isProjection ? "projection" : "regie";

createRoot(document.getElementById("root")!).render(
  <StrictMode>{isProjection ? <Projection /> : <Regie />}</StrictMode>,
);
