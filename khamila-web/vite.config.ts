import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";

const shim = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: [
      { find: "@hatch/space-sdk/client", replacement: shim("./src/shims/space-sdk-client.tsx") },
      { find: "@hatch/space-sdk/fields", replacement: shim("./src/shims/fields.ts") },
    ],
  },
  build: { outDir: "dist", chunkSizeWarningLimit: 2500 },
});
