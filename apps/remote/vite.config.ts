import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  // Servie sous /remote/ par le serveur local de la régie.
  base: "./",
  server: { port: 1421 },
});
