import type { DatedSeries } from "../../shared/finance";
import { cached, get, mapLimit, NotFoundError, track } from "./http";
import { UNIVERSE } from "./universe";

/**
 * Cotações do Yahoo Finance (endpoint público, sem contrato: pode ter atraso e mudar sem aviso).
 * Para uso comercial, troque este arquivo por um provedor licenciado mantendo as mesmas funções.
 */
const SOURCE = "Yahoo Finance";
/** No navegador (versão estática) as consultas passam pela rota /api/yahoo, porque o Yahoo não aceita outra origem. */
const BROWSER = typeof window !== "undefined";
const BASE = BROWSER ? "/api/yahoo" : "https://query1.finance.yahoo.com";
const BATCH = 20;

export type Quote = {
  symbol: string;
  name: string;
  group: string;
  exchange: string;
  type: string;
  currency: string;
  price: number;
  prevClose: number | null;
  change: number | null;
  changePct: number | null;
  high: number | null;
  low: number | null;
  high52: number | null;
  low52: number | null;
  volume: number | null;
  /** Horário do negócio na bolsa (ms), não o horário da consulta. */
  asOf: number;
  marketOpen: boolean;
  source: string;
};

export type PricePoint = { t: number; p: number; v: number | null };

/** Índices que o Yahoo publica sem moeda. */
const INDEX_CURRENCY: Record<string, string> = { "^STOXX50E": "EUR" };
const defs = new Map(UNIVERSE.map(d => [d.symbol, d]));
const positive = (x: unknown): number | null => (typeof x === "number" && x > 0 ? x : null);

/** Bolsas que cotam em centavos (GBp, ZAc, ILA, USX) são convertidas para a moeda principal. */
export function minorUnit(currency: string): { currency: string; factor: number } {
  const map: Record<string, string> = { GBp: "GBP", GBX: "GBP", ZAc: "ZAR", ILA: "ILS", USX: "USD" };
  return map[currency] ? { currency: map[currency], factor: 0.01 } : { currency, factor: 1 };
}

export function parseQuote(meta: any, now = Date.now()): Quote | null {
  const raw = positive(meta?.regularMarketPrice);
  if (!raw || !meta.regularMarketTime || !meta.currency) return null;
  // Grãos continuam em US¢/bushel na tela, como o mercado negocia
  const unit = meta.instrumentType === "FUTURE" ? { currency: meta.currency, factor: 1 } : minorUnit(meta.currency);
  const f = (x: unknown) => {
    const v = positive(x);
    return v === null ? null : v * unit.factor;
  };
  const price = raw * unit.factor;
  // chartPreviousClose só é o fechamento anterior em consultas de 1 dia
  const prevClose = f(meta.previousClose ?? (meta.range === "1d" ? meta.chartPreviousClose : null));
  const def = defs.get(meta.symbol);
  const session = meta.currentTradingPeriod?.regular;
  const sec = now / 1000;
  const alwaysOpen = meta.instrumentType === "CRYPTOCURRENCY";
  const inSession = !!session && sec >= session.start && sec < session.end;
  return {
    symbol: meta.symbol,
    name: def?.name ?? meta.longName ?? meta.shortName ?? meta.symbol,
    group: def?.group ?? "Outros",
    exchange: meta.fullExchangeName ?? meta.exchangeName ?? "",
    type: meta.instrumentType ?? "",
    currency: unit.currency,
    price,
    prevClose,
    change: prevClose === null ? null : price - prevClose,
    changePct: prevClose === null ? null : (price / prevClose - 1) * 100,
    high: f(meta.regularMarketDayHigh),
    low: f(meta.regularMarketDayLow),
    high52: f(meta.fiftyTwoWeekHigh),
    low52: f(meta.fiftyTwoWeekLow),
    volume: positive(meta.regularMarketVolume),
    asOf: meta.regularMarketTime * 1000,
    // Em feriado o calendário diz "aberto", mas o último negócio é antigo
    marketOpen: (alwaysOpen || inSession) && now - meta.regularMarketTime * 1000 < 45 * 60_000,
    source: SOURCE,
  };
}

async function fetchBatch(symbols: string[]): Promise<Quote[]> {
  const url = `${BASE}/v7/finance/spark?symbols=${symbols.map(encodeURIComponent).join(",")}&range=1d&interval=1d`;
  return parseSpark(await (await get(url)).json());
}

function parseSpark(json: any): Quote[] {
  const rows: any[] = json?.spark?.result ?? [];
  // Vale o símbolo pedido: o Yahoo às vezes devolve um apelido do mesmo ativo
  return rows.map(r => parseQuote({ ...r.response?.[0]?.meta, symbol: r.symbol, currency: r.response?.[0]?.meta?.currency ?? INDEX_CURRENCY[r.symbol] })).filter((q): q is Quote => q !== null);
}

export async function fetchQuotes(symbols: string[]): Promise<Quote[]> {
  if (!symbols.length) return [];
  if (BROWSER) {
    // Um pedido só: o servidor junta os lotes e devolve uma lista com as respostas originais
    return track(SOURCE, async () => {
      const parts = (await (await get(`/api/quotes?symbols=${symbols.map(encodeURIComponent).join(",")}`)).json()) as any[];
      return parts.flatMap(parseSpark);
    });
  }
  const batches: string[][] = [];
  for (let i = 0; i < symbols.length; i += BATCH) batches.push(symbols.slice(i, i + BATCH));
  return track(SOURCE, async () => (await mapLimit(batches, 3, fetchBatch)).flat());
}

export async function fetchQuote(symbol: string): Promise<Quote> {
  return cached(`quote:${symbol}`, 20_000, async () => {
    // O lote inteiro falha com 404 quando o único símbolo é inválido
    const [q] = await fetchQuotes([symbol]);
    if (!q) throw new NotFoundError(`Ativo não encontrado: ${symbol}`);
    return q;
  });
}

const INTERVALS = { "1d": "5m", "5d": "30m", "1mo": "1d", "6mo": "1d", "1y": "1d", "5y": "1wk" } as const;
export type Range = keyof typeof INTERVALS;

async function chart(symbol: string, range: string, interval: string, events = ""): Promise<any> {
  return track(SOURCE, async () => {
    const url = `${BASE}/v8/finance/chart/${encodeURIComponent(symbol)}?range=${range}&interval=${interval}${events && `&events=${events}`}`;
    const json: any = await (await get(url)).json();
    const result = json?.chart?.result?.[0];
    if (!result) throw new NotFoundError(`Sem histórico para ${symbol}`);
    return result;
  });
}

export async function fetchHistory(symbol: string, range: Range): Promise<PricePoint[]> {
  return cached(`hist:${symbol}:${range}`, range === "1d" ? 45_000 : 15 * 60_000, async () => {
    const r = await chart(symbol, range, INTERVALS[range]);
    const factor = r.meta.instrumentType === "FUTURE" ? 1 : minorUnit(r.meta.currency).factor;
    const closes: Array<number | null> = r.indicators?.quote?.[0]?.close ?? [];
    const volumes: unknown[] = r.indicators?.quote?.[0]?.volume ?? [];
    return ((r.timestamp ?? []) as number[])
      .flatMap((t, i) => {
        const p = closes[i];
        return typeof p === "number" ? [{ t: t * 1000, p: p * factor, v: positive(volumes[i]) }] : [];
      });
  });
}

/** Fechamentos diários de 1 ano ajustados por proventos e desdobramentos, na data local da bolsa. */
export async function fetchAdjustedYear(symbol: string): Promise<DatedSeries> {
  return cached(`adj:${symbol}`, 60 * 60_000, async () => {
    const r = await chart(symbol, "1y", "1d");
    const adj: Array<number | null> = r.indicators?.adjclose?.[0]?.adjclose ?? r.indicators?.quote?.[0]?.close ?? [];
    const byDate = new Map<string, number>();
    ((r.timestamp ?? []) as number[]).forEach((t, i) => {
      const value = adj[i];
      if (typeof value === "number" && value > 0) {
        byDate.set(new Date((t + (r.meta.gmtoffset ?? 0)) * 1000).toISOString().slice(0, 10), value);
      }
    });
    return Array.from(byDate, ([date, value]) => ({ date, value }));
  });
}

/** Data do último desdobramento, grupamento ou cisão no último ano (AAAA-MM-DD). */
export async function lastSplit(symbol: string): Promise<string | null> {
  return cached(`split:${symbol}`, 6 * 3_600_000, async () => {
    const r = await chart(symbol, "1y", "1mo", "split");
    const last = Object.values((r.events?.splits ?? {}) as Record<string, { date: number }>)
      .map(e => e.date)
      .sort((a, b) => a - b)
      .at(-1);
    return last ? new Date(last * 1000).toISOString().slice(0, 10) : null;
  });
}

export async function searchSymbols(query: string) {
  return cached(`search:${query.toLowerCase()}`, 60 * 60_000, () =>
    track(SOURCE, async () => {
      const url = `${BASE}/v1/finance/search?q=${encodeURIComponent(query)}&quotesCount=8&newsCount=0`;
      const json: any = await (await get(url)).json();
      return ((json?.quotes ?? []) as any[])
        .filter(q => q.symbol)
        .map(q => ({
          symbol: q.symbol as string,
          name: (q.longname ?? q.shortname ?? q.symbol) as string,
          exchange: (q.exchDisp ?? "") as string,
          type: (q.typeDisp ?? "") as string,
        }));
    })
  );
}

export type NewsItem = { id: string; title: string; publisher: string; url: string; at: number };

/** Manchetes citando a empresa. Papéis da B3 costumam ter notícia só pelo nome. */
export async function fetchNews(symbol: string, name?: string): Promise<NewsItem[]> {
  const load = (q: string) =>
    cached(`news:${q}`, 15 * 60_000, () =>
      track(SOURCE, async () => {
        const json: any = await (await get(`${BASE}/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=0&newsCount=12`)).json();
        return ((json?.news ?? []) as any[])
          .filter(n => n.title && /^https:\/\//.test(n.link ?? ""))
          .map(n => ({ id: n.uuid as string, title: n.title as string, publisher: (n.publisher ?? "") as string, url: n.link as string, at: Number(n.providerPublishTime) * 1000 }))
          .sort((a, b) => b.at - a.at);
      })
    );
  const direct = await load(symbol);
  return direct.length || !name ? direct : load(name.replace(/ (PN|ON|\(BDR\))$/, ""));
}

/** Quantas unidades de `to` valem 1 unidade de `from`. */
export async function fxRate(from: string, to: string): Promise<number> {
  if (from === to) return 1;
  return (await fetchQuote(`${from}${to}=X`)).price;
}
