import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "../expo/api/handler";
import { exportStore, importStore, addPosition, createClient, deleteClient, listClients, listPositions } from "../expo/client/wealthDb";
import { findAsset, parseCommand, parseNavigation } from "../shared/commands";
import { priceStats } from "../shared/finance";
import { UNIVERSE } from "./market/universe";

describe("linha de comando", () => {
  it("entende ticker, função e a combinação dos dois", () => {
    expect(parseCommand("petr4")).toEqual({ view: "empresa", symbol: "PETR4" });
    expect(parseCommand("mapa")).toEqual({ view: "mapa" });
    expect(parseCommand("AAPL COMP")).toEqual({ view: "comparar", symbol: "AAPL" });
    expect(parseCommand("banco do brasil")).toBeNull();
    expect(parseCommand("PETR4 XYZ")).toBeNull();
  });

  it("encontra o ativo pelo jeito que se fala", () => {
    const find = (t: string) => findAsset(t, UNIVERSE)?.symbol;
    expect(find("cotação da Petrobras")).toBe("PETR4.SA");
    expect(find("quanto está o dólar")).toBe("USDBRL=X");
    expect(find("petr 4")).toBe("PETR4.SA");
    expect(find("banco do brasil")).toBe("BBAS3.SA");
    expect(find("ibovespa")).toBe("^BVSP");
    expect(find("preço da soja")).toBe("ZS=F");
    expect(find("me conte uma piada")).toBeUndefined();
  });

  it("só navega com verbo, para não engolir perguntas à IA", () => {
    expect(parseNavigation("abrir Petrobras", UNIVERSE)).toEqual({ view: "empresa", symbol: "PETR4.SA" });
    expect(parseNavigation("comparar Vale", UNIVERSE)).toEqual({ view: "comparar", symbol: "VALE3.SA" });
    expect(parseNavigation("mostrar juros", UNIVERSE)).toEqual({ view: "juros" });
    expect(parseNavigation("a Petrobras está cara?", UNIVERSE)).toBeNull();
  });
});

describe("desempenho", () => {
  it("calcula retornos por data e posição na faixa", () => {
    const series = Array.from({ length: 366 }, (_, i) => ({ date: new Date(Date.UTC(2025, 5, 1 + i)).toISOString().slice(0, 10), value: 100 + i }));
    const s = priceStats(series);
    expect(s.year).toBeCloseTo(3.65);
    expect(s.month).toBeCloseTo(465 / 435 - 1);
    expect(s.ytd).toBeCloseTo(465 / 313 - 1);
    expect(s.position).toBe(1);
    expect(priceStats(series.slice(-90)).year).toBeNull();
  });
});

describe("API do expo.app", () => {
  const upstream = vi.fn();
  beforeEach(() => vi.stubGlobal("fetch", upstream));
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); upstream.mockReset(); });
  const url = (p: string) => `https://x.expo.app${p}`;
  const ask = (code: string, body: object = { model: "claude-fable-5", max_tokens: 16000 }) =>
    POST(new Request(url("/api/ai/v1/messages?beta=true"), { method: "POST", headers: { "x-access-code": code }, body: JSON.stringify(body) }));

  it("junta os lotes de cotações e falha inteira se um lote falhar", async () => {
    upstream.mockImplementation(async () => new Response('{"a":1}'));
    const symbols = Array.from({ length: 25 }, (_, i) => `T${i}`).join(",");
    expect(await (await GET(new Request(url(`/api/quotes?symbols=${symbols}`)))).json()).toEqual([{ a: 1 }, { a: 1 }]);
    upstream.mockImplementationOnce(async () => new Response("", { status: 429 }));
    expect((await GET(new Request(url(`/api/quotes?symbols=${symbols}`)))).status).toBe(502);
  });

  it("não vira proxy aberto", async () => {
    for (const p of ["/api/yahoo/v7/finance/download/X", "/api/yahoo/v8/finance/chart/../../x", "/api/quotes?symbols=a/b", "/api/outra"]) {
      expect((await GET(new Request(url(p)))).status).toBeGreaterThanOrEqual(400);
    }
    expect((await GET(new Request(url("/api/quotes?symbols=A"), { headers: { "sec-fetch-site": "cross-site" } }))).status).toBe(403);
    expect(upstream).not.toHaveBeenCalled();
  });

  it("só chama a IA com chave, código forte e correto, e modelo previsto", async () => {
    expect((await ask("x")).status).toBe(503);
    vi.stubEnv("ANTHROPIC_API_KEY", "k");
    vi.stubEnv("TERMINAL_ACCESS_CODE", "curto");
    expect((await ask("curto")).status).toBe(503);
    vi.stubEnv("TERMINAL_ACCESS_CODE", "codigo-bem-longo");
    expect((await ask("errado")).status).toBe(401);
    expect((await ask("codigo-bem-longo", { model: "outro", max_tokens: 10 })).status).toBe(400);
    expect(upstream).not.toHaveBeenCalled();
    upstream.mockResolvedValue(new Response("{}"));
    expect((await ask("codigo-bem-longo")).status).toBe(200);
    expect(upstream.mock.calls[0][1].headers["x-api-key"]).toBe("k");
  });
});

describe("carteiras no navegador", () => {
  beforeEach(() => {
    const m = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("guarda, exporta, restaura e apaga em cascata", async () => {
    const { id } = await createClient(1, { name: "Ana", baseCurrency: "BRL", riskProfile: "moderado" } as any);
    await addPosition(1, { clientId: id, symbol: "PETR4.SA", assetClass: "acoes", currency: "BRL", quantity: "10", avgCost: "30", manualPrice: null } as any);
    const copy = exportStore();
    await deleteClient(1, id);
    expect(await listPositions(1, id)).toEqual([]);
    importStore(copy);
    expect((await listClients(1))[0].createdAt).toBeInstanceOf(Date);
    expect(await listPositions(1, id)).toHaveLength(1);
    expect(() => importStore('{"version":1}')).toThrow("não é um backup");
    expect(await listClients(1)).toHaveLength(1);
  });
});
