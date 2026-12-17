import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";

// The engine writes its JSON results to ./results; Vite serves that folder as static files.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  publicDir: "results",
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
});
