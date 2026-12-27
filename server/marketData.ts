import { getSourceStatuses, type SourceStatus } from "./market/http";
import { getMacro, type MacroPoint } from "./market/macro";
import { UNIVERSE } from "./market/universe";
import { fetchQuotes, type Quote } from "./market/yahoo";
import { cvmFilings } from "./market/cvm";
import { getWebSocketServer } from "./websocket";

/**
 * Feed do terminal: consulta as cotações reais do universo e transmite só o que mudou.
 * Se a fonte cair, as cotações antigas continuam com o horário original e a falha aparece na tela.
 */
export type { Quote } from "./market/yahoo";

export type MarketSnapshot = { quotes: Quote[]; sources: SourceStatus[]; fetchedAt: number | null };

const POLL_MS = 30_000;
const quotes = new Map<string, Quote>();
let fetchedAt: number | null = null;
let timer: NodeJS.Timeout | null = null;
let polling: Promise<void> | null = null;

export async function pollMarket(): Promise<void> {
  if (polling) return polling;
  polling = (async () => {
    try {
      const fresh = await fetchQuotes(UNIVERSE.map(d => d.symbol));
      const changed = fresh.filter(q => {
        const old = quotes.get(q.symbol);
        return !old || old.price !== q.price || old.asOf !== q.asOf || old.marketOpen !== q.marketOpen;
      });
      fresh.forEach(q => quotes.set(q.symbol, q));
      fetchedAt = Date.now();
      if (changed.length) getWebSocketServer()?.emit("market:tick", { quotes: changed, at: fetchedAt });
    } catch (error) {
      console.error("[MarketFeed]", error instanceof Error ? error.message : error);
    } finally {
      polling = null;
    }
  })();
  return polling;
}

export async function getMarketSnapshot(): Promise<MarketSnapshot> {
  if (!quotes.size) await pollMarket();
  return { quotes: UNIVERSE.flatMap(d => quotes.get(d.symbol) ?? []), sources: getSourceStatuses(), fetchedAt };
}

/** Resumo em texto para o assistente, sempre com o horário de cada dado. */
export async function getMarketContextText(): Promise<string> {
  const { quotes: list } = await getMarketSnapshot();
  const macro: MacroPoint[] = await getMacro().catch(() => []);
  const q = list.map(
    x =>
      `${x.symbol} (${x.name}): ${x.price} ${x.currency}${x.changePct === null ? "" : ` ${x.changePct >= 0 ? "+" : ""}${x.changePct.toFixed(2)}%`}` +
      ` [${new Date(x.asOf).toISOString().slice(0, 16)}Z${x.marketOpen ? "" : ", mercado fechado"}]`
  );
  const m = macro.map(x => `${x.label}: ${x.value} ${x.unit} (${x.date}, ${x.source})`);
  return `Agora: ${new Date().toISOString()}\nCotações (Yahoo Finance):\n${q.join("\n") || "indisponíveis"}\n\nMacro:\n${m.join("\n") || "indisponível"}`;
}

export function startMarketFeed(): void {
  if (timer) return;
  void pollMarket();
  timer = setInterval(() => void pollMarket(), POLL_MS);
  // Aquece os arquivos da CVM em segundo plano para a primeira consulta não esperar
  void cvmFilings().catch(error => console.error("[MarketFeed] CVM:", error instanceof Error ? error.message : error));
  console.log(`[MarketFeed] ${UNIVERSE.length} ativos, consulta a cada ${POLL_MS / 1000}s`);
}

export function stopMarketFeed(): void {
  if (timer) clearInterval(timer);
  timer = null;
}
