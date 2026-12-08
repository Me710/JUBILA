import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Port fixe : Tauri charge http://localhost:1420 en développement.
export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: { port: 1420, strictPort: true },
  build: { target: "es2022" },
});
