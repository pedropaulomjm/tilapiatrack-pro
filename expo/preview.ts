import { createReadStream, existsSync, readFileSync, statSync } from "fs";
import { createServer } from "http";
import path from "path";
import { GET, POST } from "./api/handler";

/** Servidor local para conferir expo/dist; a hospedagem real é feita pelo Expo. */
const dist = path.join(import.meta.dirname, "dist");
const TYPES: Record<string, string> = { ".js": "text/javascript", ".css": "text/css", ".json": "application/json" };
const port = Number(process.env.PORT ?? 8099);

createServer(async (req, res) => {
  const url = new URL(req.url!, `http://localhost:${port}`);
  if (url.pathname.startsWith("/api/")) {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const request = new Request(url, { method: req.method, headers: req.headers as Record<string, string>, body: req.method === "POST" ? Buffer.concat(chunks) : undefined });
    const out = await (req.method === "POST" ? POST : GET)(request);
    res.writeHead(out.status, Object.fromEntries(out.headers));
    return void res.end(Buffer.from(await out.arrayBuffer()));
  }
  if (url.pathname === "/") return void res.writeHead(200, { "content-type": "text/html" }).end(readFileSync(path.join(dist, "server/index.html")));
  const file = path.join(dist, "client", path.normalize(url.pathname));
  if (!existsSync(file) || !statSync(file).isFile()) return void res.writeHead(404).end();
  res.writeHead(200, { "content-type": TYPES[path.extname(file)] ?? "application/octet-stream" });
  createReadStream(file).pipe(res);
}).listen(port, () => console.log(`http://localhost:${port}`));
