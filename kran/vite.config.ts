import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

// «Хапай!» on its own: built at the site root for its own Vercel project.
export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  base: "/",
  build: {
    target: "es2020",
    outDir: fileURLToPath(new URL("../dist-kran", import.meta.url)),
    emptyOutDir: true,
    sourcemap: false,
  },
});
