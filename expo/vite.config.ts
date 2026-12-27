import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import path from "path";
import { defineConfig, type Plugin } from "vite";

const root = path.resolve(import.meta.dirname, "..");
const here = (f: string) => path.resolve(import.meta.dirname, "client", f);

/** Módulos do servidor trocados por versões que rodam no navegador, com o mesmo contrato. */
const SWAPS: Record<string, string> = {
  "server/market/cvm.ts": here("cvm.ts"),
  "server/market/sec.ts": here("sec.ts"),
  "server/market/macro.ts": here("macro.ts"),
  "server/marketData.ts": here("marketData.ts"),
  "server/wealthDb.ts": here("wealthDb.ts"),
  "server/anthropic.ts": here("anthropic.ts"),
  "server/_core/trpc.ts": here("trpc-core.ts"),
  "server/_core/env.ts": here("env.ts"),
  "server/_core/llm.ts": here("unavailable.ts"),
  "server/_core/voiceTranscription.ts": here("unavailable.ts"),
};

const swapServerModules: Plugin = {
  name: "swap-server-modules",
  enforce: "pre",
  async resolveId(source, importer, options) {
    if (!importer || !source.startsWith(".")) return null;
    const found = await this.resolve(source, importer, { ...options, skipSelf: true });
    return found && (SWAPS[path.relative(root, found.id)] ?? null);
  },
};

export default defineConfig({
  root: path.resolve(import.meta.dirname, "client"),
  plugins: [swapServerModules, react(), tailwindcss()],
  resolve: { alias: { "@": path.resolve(root, "client/src"), "@shared": path.resolve(root, "shared") } },
  build: { outDir: path.resolve(import.meta.dirname, "dist/client"), emptyOutDir: true, chunkSizeWarningLimit: 1500 },
});
