import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Every app's node_modules links to the same shared packages, so keep Vite's
  // pre-bundle cache in the app's own folder instead of inside node_modules.
  cacheDir: ".vite",
});
