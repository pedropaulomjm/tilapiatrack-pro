import { describe, expect, it } from "vitest";
import { alignSeries, dcf, dcfSensitivity, mergerModel, parseNumber, portfolioRisk, type DatedSeries } from "../shared/finance";
import { checkShares, isDealSubject, mapAccount } from "./market/cvm";
import { rollLtm, type Flows } from "./market/fundamentals";
import { buildSecStatements } from "./market/sec";
import { normalizeSymbol, UNIVERSE } from "./market/universe";
import { parseQuote } from "./market/yahoo";

const NOW = Date.parse("2026-12-23T15:00:00Z");
const meta = (over: object = {}) => ({
  symbol: "PETR4.SA", currency: "BRL", instrumentType: "EQUITY", regularMarketPrice: 40, previousClose: 38,
  regularMarketTime: NOW / 1000 - 60, currentTradingPeriod: { regular: { start: NOW / 1000 - 3600, end: NOW / 1000 + 3600 } }, ...over,
});

describe("cotações", () => {
  it("calcula a variação sobre o fechamento anterior e preserva o horário do negócio", () => {
    const q = parseQuote(meta(), NOW)!;
    expect(q.change).toBeCloseTo(2);
    expect(q.changePct).toBeCloseTo(5.2632, 3);
    expect(q.asOf).toBe(NOW - 60_000);
    expect(q.marketOpen).toBe(true);
  });
  it("não inventa valores ausentes", () => {
    const q = parseQuote(meta({ previousClose: undefined, regularMarketDayHigh: 0, regularMarketVolume: 0 }), NOW)!;
    expect([q.change, q.changePct, q.high, q.volume]).toEqual([null, null, null, null]);
    expect(parseQuote(meta({ regularMarketPrice: 0 }), NOW)).toBeNull();
  });
  it("trata negócio antigo dentro do pregão como mercado fechado", () => {
    expect(parseQuote(meta({ regularMarketTime: NOW / 1000 - 86_400 }), NOW)!.marketOpen).toBe(false);
  });
  it("converte pence para libras", () => {
    const q = parseQuote(meta({ currency: "GBp", regularMarketPrice: 250, previousClose: 200 }), NOW)!;
    expect(q.currency).toBe("GBP");
    expect(q.price).toBeCloseTo(2.5);
    expect(q.changePct).toBeCloseTo(25);
  });
  it("normaliza tickers e não repete ativos", () => {
    expect(normalizeSymbol("petr4")).toBe("PETR4.SA");
    expect(normalizeSymbol("AAPL")).toBe("AAPL");
    expect(new Set(UNIVERSE.map(u => u.symbol)).size).toBe(UNIVERSE.length);
  });
});

describe("demonstrações", () => {
  it("corrige número de ações informado em milhares e recusa o que não confere", () => {
    expect(checkShares({ on: 500, pn: 500 }, 2_000_000, 2).shares).toEqual({ on: 500_000, pn: 500_000 });
    expect(checkShares({ on: 500_000, pn: 500_000 }, 2_000_000, 2).shares).toEqual({ on: 500_000, pn: 500_000 });
    const bad = checkShares({ on: 10, pn: 0 }, 2_000_000, 2);
    expect(bad.shares).toBeNull();
    expect(bad.sharesNote).toBeTruthy();
  });
  it("reconhece as contas da CVM", () => {
    expect(mapAccount("DRE", "3.01", "Receita de Venda")).toBe("revenue");
    expect(mapAccount("BPP", "2.03", "Patrimônio Líquido Consolidado")).toBe("equity");
    expect(mapAccount("DFC_MI", "6.02.01", "Aquisição de imobilizado")).toBe("capex");
    expect(mapAccount("DFC_MI", "6.02.02", "Venda de imobilizado")).toBeNull();
  });
  it("soma 12 meses e propaga dado faltante", () => {
    const f = (x: number | null) => ({ revenue: x, ebit: x, da: x, netIncome: x, cfo: x, capex: x }) as unknown as Flows;
    const ltm = rollLtm(f(100), { ...f(80), netIncome: null } as Flows, f(70));
    expect(ltm.revenue).toBe(110);
    expect(ltm.netIncome).toBeNull();
  });
  it("monta 12 meses a partir do XBRL da SEC", () => {
    const flow = (start: string, end: string, val: number, form: string) => ({ start, end, val, form, filed: end, accn: end });
    const usd = (units: object[]) => ({ units: { USD: units } });
    const s = buildSecStatements({
      entityName: "Teste Inc",
      facts: {
        dei: {},
        "us-gaap": {
          Revenues: usd([flow("2025-01-01", "2025-12-31", 100, "10-K"), flow("2025-01-01", "2025-09-30", 70, "10-Q"), flow("2026-01-01", "2026-09-30", 90, "10-Q")]),
          NetIncomeLoss: usd([flow("2025-01-01", "2025-12-31", 10, "10-K"), flow("2025-01-01", "2025-09-30", 7, "10-Q"), flow("2026-01-01", "2026-09-30", 9, "10-Q")]),
          Assets: usd([{ end: "2026-09-30", val: 500, form: "10-Q", filed: "2026-11-01", accn: "x" }]),
        },
      },
    }, "2026-12-23");
    expect(s.ltm?.revenue).toBe(120);
    expect(s.ltm?.netIncome).toBe(12);
    expect(s.balance?.totalAssets).toBe(500);
    expect(s.ltm?.ebitda).toBeNull();
  });
  it("separa operações de M&A de outros fatos", () => {
    expect(isDealSubject("Aquisição de participação societária na Empresa X")).toBe(true);
    expect(isDealSubject("Pagamento de dividendos")).toBe(false);
  });
});

describe("cálculos", () => {
  it("lê números no padrão brasileiro", () => {
    const cases: Array<[string, number | null]> = [
      ["1.234,56", 1234.56], ["250.000.000", 250_000_000], ["1.000", 1000], ["12.5", 12.5], ["0.125", 0.125], ["0,15", 0.15], ["-1.174,7", -1174.7], ["abc", null], ["", null],
    ];
    cases.forEach(([text, value]) => expect(parseNumber(text), text).toBe(value));
  });
  it("DCF bate com a conta manual", () => {
    // 1 ano: 110/1,1 = 100; perpetuidade 110/0,1/1,1 = 1000
    const r = dcf({ baseFcf: 100, growth: 0.1, years: 1, terminalGrowth: 0, wacc: 0.1, netDebt: 100, shares: 10 });
    expect(r.enterpriseValue).toBeCloseTo(1100);
    expect(r.perShare).toBeCloseTo(100);
    expect(() => dcf({ baseFcf: 100, growth: 0, years: 5, terminalGrowth: 0.1, wacc: 0.1, netDebt: 0, shares: 1 })).toThrow();
  });
  it("o centro da sensibilidade é o caso-base", () => {
    const i = { baseFcf: 100, growth: 0.05, years: 5, terminalGrowth: 0.03, wacc: 0.12, netDebt: 0, shares: 10 };
    expect(dcfSensitivity(i).grid[2][2]).toBeCloseTo(dcf(i).perShare);
  });
  it("a sinergia de equilíbrio zera a diluição", () => {
    const i = {
      acquirer: { netIncome: 100, shares: 100, price: 10 }, target: { netIncome: 10, shares: 50, price: 8 },
      premium: 0.25, stockPct: 0.5, costOfDebt: 0.1, taxRate: 0.34, synergies: 0, fees: 5,
    };
    const r = mergerModel(i);
    expect(r.equityPurchase).toBe(500);
    expect(r.newShares).toBe(25);
    expect(r.newDebt).toBe(255);
    expect(r.accretion!).toBeLessThan(0);
    expect(mergerModel({ ...i, synergies: r.breakevenSynergies }).accretion!).toBeCloseTo(0, 10);
  });
  it("carteira igual ao índice tem beta 1; metade em caixa, beta 0,5", () => {
    const series: DatedSeries = Array.from({ length: 120 }, (_, i) => ({
      date: new Date(Date.UTC(2026, 0, 1) + i * 86_400_000).toISOString().slice(0, 10), value: 100 + 5 * Math.sin(i) + i / 10,
    }));
    expect(portfolioRisk([{ weight: 1, series }], series, 0.1)!.beta).toBeCloseTo(1);
    expect(portfolioRisk([{ weight: 0.5, series }], series, null)!.beta).toBeCloseTo(0.5);
    expect(portfolioRisk([{ weight: 1, series: series.slice(0, 20) }], null, null)).toBeNull();
  });
  it("fim de semana de cripto não dilui a volatilidade", () => {
    const daily: DatedSeries = Array.from({ length: 200 }, (_, i) => ({
      date: new Date(Date.UTC(2026, 0, 1) + i * 86_400_000).toISOString().slice(0, 10), value: 100 + 5 * Math.sin(i),
    }));
    const weekdays = daily.filter(p => ![0, 6].includes(new Date(p.date).getUTCDay()));
    const flat = daily.map(p => ({ ...p, value: 1 }));
    const alone = portfolioRisk([{ weight: 1, series: weekdays }], weekdays, null)!;
    const mixed = portfolioRisk([{ weight: 1, series: weekdays }, { weight: 0, series: flat }], weekdays, null)!;
    expect(mixed.annualVol).toBeCloseTo(alone.annualVol, 10);
    expect(mixed.var95).toBeCloseTo(alone.var95, 10);
  });
  it("alinha feriados repetindo o último preço", () => {
    const a = [{ date: "2026-01-01", value: 1 }, { date: "2026-01-02", value: 2 }, { date: "2026-01-03", value: 3 }];
    expect(alignSeries([a, [a[0], a[2]]]).values).toEqual([[1, 2, 3], [1, 1, 3]]);
  });
});
