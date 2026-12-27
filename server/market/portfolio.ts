import type { WealthClient, WealthPosition } from "../../drizzle/schema";
import { portfolioRisk, type DatedSeries, type RiskStats } from "../../shared/finance";
import { riskFree } from "./macro";
import { fetchAdjustedYear, fetchQuote, fxRate } from "./yahoo";

export type PositionRow = {
  id: number;
  symbol: string;
  name: string;
  assetClass: WealthPosition["assetClass"];
  currency: string;
  quantity: number;
  avgCost: number;
  price: number | null;
  priceAsOf: number | null;
  manual: boolean;
  /** Na moeda-base do cliente. */
  value: number | null;
  weight: number | null;
  pnl: number | null;
  pnlPct: number | null;
  dayChange: number | null;
  error: string | null;
};

export type PortfolioReport = {
  baseCurrency: string;
  total: number;
  pnl: number;
  dayChange: number;
  rows: PositionRow[];
  byClass: Array<{ key: string; weight: number }>;
  byCurrency: Array<{ key: string; weight: number }>;
  risk: RiskStats | null;
  benchmark: string;
  riskFreeLabel: string | null;
  warnings: string[];
};

const BENCHMARKS: Record<string, { symbol: string; name: string; currency: string }> = {
  BRL: { symbol: "^BVSP", name: "Ibovespa", currency: "BRL" },
};
const DEFAULT_BENCHMARK = { symbol: "^GSPC", name: "S&P 500", currency: "USD" };

/** Série convertida para a moeda-base com o câmbio de cada dia. */
async function seriesInBase(symbol: string, currency: string, base: string): Promise<DatedSeries> {
  const prices = await fetchAdjustedYear(symbol);
  if (currency === base) return prices;
  const fx = await fetchAdjustedYear(`${currency}${base}=X`);
  let i = 0;
  return prices.flatMap(p => {
    while (i + 1 < fx.length && fx[i + 1].date <= p.date) i++;
    return fx[i] && fx[i].date <= p.date ? [{ date: p.date, value: p.value * fx[i].value }] : [];
  });
}

export async function analyzePortfolio(client: Pick<WealthClient, "baseCurrency">, positions: WealthPosition[]): Promise<PortfolioReport> {
  const base = client.baseCurrency;
  const warnings: string[] = [];
  const rows = await Promise.all(
    positions.map(async (p): Promise<PositionRow> => {
      const quantity = Number(p.quantity);
      const avgCost = Number(p.avgCost);
      const row: PositionRow = {
        id: p.id, symbol: p.symbol, name: p.symbol, assetClass: p.assetClass, currency: p.currency, quantity, avgCost,
        price: null, priceAsOf: null, manual: p.manualPrice !== null,
        value: null, weight: null, pnl: null, pnlPct: null, dayChange: null, error: null,
      };
      try {
        const fx = await fxRate(p.currency, base);
        let change = 0;
        if (p.manualPrice !== null) row.price = Number(p.manualPrice);
        else {
          const q = await fetchQuote(p.symbol);
          if (q.currency !== p.currency) throw new Error(`Cotado em ${q.currency}, cadastrado em ${p.currency}`);
          row.name = q.name;
          row.price = q.price;
          row.priceAsOf = q.asOf;
          change = q.change ?? 0;
        }
        row.value = row.price * quantity * fx;
        row.pnl = (row.price - avgCost) * quantity * fx;
        row.pnlPct = avgCost > 0 ? row.price / avgCost - 1 : null;
        row.dayChange = change * quantity * fx;
      } catch (error) {
        row.error = error instanceof Error ? error.message : String(error);
      }
      return row;
    })
  );

  const failed = rows.filter(r => r.error);
  if (failed.length) warnings.push(`Fora do total por falta de preço: ${failed.map(r => r.symbol).join(", ")}.`);
  const total = rows.reduce((s, r) => s + (r.value ?? 0), 0);
  rows.forEach(r => (r.weight = r.value !== null && total !== 0 ? r.value / total : null));

  const group = (key: (r: PositionRow) => string) => {
    const m = new Map<string, number>();
    rows.forEach(r => r.weight !== null && m.set(key(r), (m.get(key(r)) ?? 0) + r.weight));
    return Array.from(m, ([k, weight]) => ({ key: k, weight })).sort((a, b) => b.weight - a.weight);
  };

  // Risco: só ativos com preço de mercado têm oscilação observável
  const bench = BENCHMARKS[base] ?? DEFAULT_BENCHMARK;
  const priced = rows.filter(r => !r.manual && r.weight !== null);
  const skipped: string[] = [];
  const series = (
    await Promise.all(
      priced.map(async r => {
        try {
          const s = await seriesInBase(r.symbol, r.currency, base);
          if (s.length < 61) throw new Error("histórico curto");
          return { weight: r.weight!, series: s };
        } catch {
          skipped.push(r.symbol);
          return null;
        }
      })
    )
  ).filter((x): x is { weight: number; series: DatedSeries } => x !== null);
  const [benchSeries, rf] = await Promise.all([
    seriesInBase(bench.symbol, bench.currency, base).catch(() => null),
    riskFree(base),
  ]);
  const risk = portfolioRisk(series, benchSeries, rf?.rate ?? null);
  if (skipped.length) warnings.push(`Fora do cálculo de risco por falta de histórico: ${skipped.join(", ")}.`);
  if (rows.some(r => r.manual)) warnings.push("Ativos com preço informado à mão entram no risco com oscilação e rendimento zero.");
  if (rows.some(r => r.currency !== base)) warnings.push("O resultado usa o câmbio atual; o câmbio da data de compra não é registrado.");

  return {
    baseCurrency: base,
    total,
    pnl: rows.reduce((s, r) => s + (r.pnl ?? 0), 0),
    dayChange: rows.reduce((s, r) => s + (r.dayChange ?? 0), 0),
    rows: rows.sort((a, b) => (b.value ?? -Infinity) - (a.value ?? -Infinity)),
    byClass: group(r => r.assetClass),
    byCurrency: group(r => r.currency),
    risk,
    benchmark: bench.name,
    riskFreeLabel: rf?.label ?? null,
    warnings,
  };
}
