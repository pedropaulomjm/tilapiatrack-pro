/**
 * API do expo.app. O plano gratuito dá 10 ms de CPU por pedido, então aqui só se repassa texto:
 * quem interpreta os dados é o navegador.
 */
const YAHOO = "https://query1.finance.yahoo.com";
const YAHOO_PATHS = /^\/(v7\/finance\/spark|v8\/finance\/chart\/[A-Za-z0-9.^=%-]{1,30}|v1\/finance\/search)$/;
const SYMBOL = /^[A-Za-z0-9.^=-]{1,20}$/;
const BATCH = 20;
const AI_MODEL = "claude-fable-5";
const AI_MAX_BODY = 600_000;

const fail = (status: number, message: string) =>
  Response.json({ type: "error", error: { type: "api_error", message } }, { status, headers: { "cache-control": "no-store" } });

const yahoo = (path: string) =>
  fetch(YAHOO + path, {
    headers: { "user-agent": "Mozilla/5.0 (compatible; MarketTerminal/1.0)", accept: "application/json" },
    signal: AbortSignal.timeout(15_000),
  });

async function quotes(url: URL): Promise<Response> {
  const symbols = (url.searchParams.get("symbols") ?? "").split(",").filter(Boolean);
  if (!symbols.length || symbols.length > 120 || !symbols.every(s => SYMBOL.test(s))) return fail(400, "Lista de ativos inválida");
  const batches: string[] = [];
  for (let i = 0; i < symbols.length; i += BATCH) batches.push(symbols.slice(i, i + BATCH).map(encodeURIComponent).join(","));
  const parts = await Promise.all(
    batches.map(async b => {
      const res = await yahoo(`/v7/finance/spark?symbols=${b}&range=1d&interval=1d`);
      return res.ok ? { ok: true, text: await res.text() } : { ok: false, status: res.status, text: "" };
    })
  );
  const bad = parts.find(p => !p.ok);
  // Um lote faltando apareceria como ativo sumido: melhor falhar e a tela manter o último preço com o horário
  if (bad) return fail(bad.status === 404 ? 404 : 502, `Yahoo respondeu ${bad.status}`);
  return new Response(`[${parts.map(p => p.text).join(",")}]`, {
    headers: { "content-type": "application/json", "cache-control": "public, max-age=15, s-maxage=20" },
  });
}

async function proxyYahoo(url: URL): Promise<Response> {
  const path = url.pathname.slice("/api/yahoo".length);
  if (!YAHOO_PATHS.test(path)) return fail(404, "Rota inexistente");
  const res = await yahoo(path + url.search);
  if (!res.ok) return fail(res.status === 404 ? 404 : 502, `Yahoo respondeu ${res.status}`);
  return new Response(res.body, {
    headers: { "content-type": "application/json", "cache-control": "public, max-age=30, s-maxage=60" },
  });
}

/** Sem código de acesso forte a IA fica desligada: o endereço é público e a conta é do dono da chave. */
function aiConfig() {
  const env = globalThis.process?.env ?? {};
  const key = env.ANTHROPIC_API_KEY;
  const code = env.TERMINAL_ACCESS_CODE;
  return key && code && code.length >= 12 ? { key, code } : null;
}

async function ai(request: Request): Promise<Response> {
  const config = aiConfig();
  if (!config) return fail(503, "IA não configurada");
  if (request.headers.get("x-access-code") !== config.code) return fail(401, "Código de acesso inválido");
  const text = await request.text();
  if (text.length > AI_MAX_BODY) return fail(413, "Pedido grande demais");
  const body = JSON.parse(text) as { model?: string; max_tokens?: number };
  if (body.model !== AI_MODEL || !(Number(body.max_tokens) <= 16_000)) return fail(400, "Parâmetros não permitidos");
  const headers: Record<string, string> = {
    "content-type": "application/json",
    "x-api-key": config.key,
    "anthropic-version": "2023-06-01",
  };
  const beta = request.headers.get("anthropic-beta");
  if (beta) headers["anthropic-beta"] = beta;
  const res = await fetch("https://api.anthropic.com/v1/messages?beta=true", { method: "POST", headers, body: text });
  return new Response(res.body, { status: res.status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
}

const guard = async (fn: () => Promise<Response> | Response) => {
  try {
    return await fn();
  } catch (error) {
    console.error(error);
    return fail(502, "Fonte de dados indisponível");
  }
};

const foreign = (request: Request) => request.headers.get("sec-fetch-site") === "cross-site";

export function GET(request: Request): Promise<Response> {
  return guard(() => {
    const url = new URL(request.url);
    if (foreign(request)) return fail(403, "Origem não permitida");
    if (url.pathname === "/api/status") {
      return Response.json({ ai: aiConfig() !== null }, { headers: { "cache-control": "public, max-age=60" } });
    }
    if (url.pathname === "/api/quotes") return quotes(url);
    if (url.pathname.startsWith("/api/yahoo/")) return proxyYahoo(url);
    return fail(404, "Rota inexistente");
  });
}

export function POST(request: Request): Promise<Response> {
  return guard(() => {
    if (foreign(request)) return fail(403, "Origem não permitida");
    return new URL(request.url).pathname === "/api/ai/v1/messages" ? ai(request) : fail(404, "Rota inexistente");
  });
}
