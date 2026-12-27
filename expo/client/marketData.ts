import { marketContextText } from "../../server/market/context";
import { getSourceStatuses } from "../../server/market/http";
import { UNIVERSE } from "../../server/market/universe";
import { fetchQuotes, type Quote } from "../../server/market/yahoo";
import type { MarketSnapshot } from "../../server/marketData";

export type { MarketSnapshot, Quote } from "../../server/marketData";

const quotes = new Map<string, Quote>();
let fetchedAt: number | null = null;

/** Se a fonte cair, mantém os últimos preços com o horário original e a falha aparece na tela. */
export async function getMarketSnapshot(): Promise<MarketSnapshot> {
  if (!fetchedAt || Date.now() - fetchedAt > 20_000) {
    try {
      (await fetchQuotes(UNIVERSE.map(d => d.symbol))).forEach(q => quotes.set(q.symbol, q));
      fetchedAt = Date.now();
    } catch (error) {
      console.error("[Cotações]", error);
    }
  }
  return { quotes: UNIVERSE.flatMap(d => quotes.get(d.symbol) ?? []), sources: getSourceStatuses(), fetchedAt };
}

export const getMarketContextText = async () => marketContextText((await getMarketSnapshot()).quotes);
