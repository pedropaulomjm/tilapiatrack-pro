import { build as bundle } from "esbuild";
import { cpSync, existsSync, renameSync, rmSync, writeFileSync } from "fs";
import path from "path";
import { build } from "vite";

/** Monta expo/dist no formato que o `eas deploy` publica: client/ (arquivos) e server/ (funções). */
const here = import.meta.dirname;
const dist = path.join(here, "dist");
const data = path.join(here, "data");
const fn = "_expo/functions/api/[...path]+api.js";

async function main() {
  if (!existsSync(path.join(data, "meta.json"))) throw new Error("Faltam os dados: rode antes `pnpm expo:data`");
  rmSync(dist, { recursive: true, force: true });
  await build({ configFile: path.join(here, "vite.config.ts") });
  cpSync(data, path.join(dist, "client/data"), { recursive: true });
  await bundle({
    entryPoints: [path.join(here, "api/handler.ts")],
    outfile: path.join(dist, "server", fn),
    bundle: true, format: "cjs", platform: "neutral", target: "es2022", minify: true,
  });
  // Como no `expo export`, a página fica em server/ e só os arquivos estáticos em client/
  renameSync(path.join(dist, "client/index.html"), path.join(dist, "server/index.html"));
  writeFileSync(
    path.join(dist, "server/_expo/routes.json"),
    JSON.stringify({
      apiRoutes: [{ file: fn, page: "/api/[...path]", namedRegex: "^/api(?:/(?<path>.+?))?(?:/)?$", routeKeys: { path: "path" } }],
      htmlRoutes: [{ file: "./index.tsx", page: "/index", namedRegex: "^/(?:/)?$", routeKeys: {} }],
      notFoundRoutes: [], redirects: [], rewrites: [],
    })
  );
  console.log("Pronto: expo/dist");
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
