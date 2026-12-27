/**
 * Cálculos financeiros puros (sem I/O) usados pelo servidor, pela UI e pelo assistente.
 * Percentuais são sempre frações (0.12 = 12%).
 */

export function mean(xs: number[]): number {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN;
}

export function stdev(xs: number[]): number {
  if (xs.length < 2) return NaN;
  const m = mean(xs);
  return Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1));
}

export function quantile(xs: number[], q: number): number {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return s[lo] + (s[hi] - s[lo]) * (pos - lo);
}

export function median(xs: Array<number | null | undefined>): number | null {
  const v = xs.filter((x): x is number => typeof x === "number" && Number.isFinite(x));
  return v.length ? quantile(v, 0.5) : null;
}

// ---------- Risco de carteira ----------

export type DatedSeries = Array<{ date: string; value: number }>;

export type RiskStats = {
  from: string;
  to: string;
  observations: number;
  annualReturn: number;
  annualVol: number;
  sharpe: number | null;
  beta: number | null;
  maxDrawdown: number;
  /** Perda histórica de 1 dia a 95% (fração positiva do patrimônio). */
  var95: number;
};

const MIN_OBSERVATIONS = 60;
const TRADING_DAYS = 252;

/** Alinha séries na união das datas, repetindo o último valor conhecido (feriados distintos). */
export function alignSeries(series: DatedSeries[]): { dates: string[]; values: number[][] } {
  if (!series.length || series.some(s => !s.length)) return { dates: [], values: [] };
  const start = series.map(s => s[0].date).sort().at(-1)!;
  // Encerra na menor "última data", para não inventar retorno zero de quem ainda não abriu
  const end = series.map(s => s[s.length - 1].date).sort()[0];
  const all = new Set<string>();
  series.forEach(s => s.forEach(p => p.date >= start && p.date <= end && all.add(p.date)));
  const dates = Array.from(all).sort();
  const values = series.map(s => {
    let i = 0;
    return dates.map(d => {
      while (i + 1 < s.length && s[i + 1].date <= d) i++;
      return s[i].value;
    });
  });
  return { dates, values };
}

/**
 * Risco da composição ATUAL aplicada ao histórico (pesos constantes, rebalanceados por dia).
 * Pesos podem somar menos de 1: o restante (caixa/renda fixa marcada à mão) entra com retorno zero.
 */
export function portfolioRisk(
  assets: Array<{ weight: number; series: DatedSeries }>,
  benchmark: DatedSeries | null,
  riskFreeAnnual: number | null
): RiskStats | null {
  if (!assets.length) return null;
  const all = benchmark ? [...assets.map(a => a.series), benchmark] : assets.map(a => a.series);
  const union = alignSeries(all);
  // Calendário do índice (ou dias úteis): cripto negocia no fim de semana e diluiria volatilidade e VaR
  const sessions = benchmark ? new Set(benchmark.map(p => p.date)) : null;
  const keep = union.dates.map(d => (sessions ? sessions.has(d) : ![0, 6].includes(new Date(d).getUTCDay())));
  const dates = union.dates.filter((_, i) => keep[i]);
  const values = union.values.map(v => v.filter((_, i) => keep[i]));
  if (dates.length < MIN_OBSERVATIONS + 1) return null;

  const rets: number[] = [];
  const bench: number[] = [];
  for (let t = 1; t < dates.length; t++) {
    rets.push(assets.reduce((sum, a, i) => sum + a.weight * (values[i][t] / values[i][t - 1] - 1), 0));
    if (benchmark) {
      const b = values[values.length - 1];
      bench.push(b[t] / b[t - 1] - 1);
    }
  }

  let wealth = 1;
  let peak = 1;
  let maxDrawdown = 0;
  for (const r of rets) {
    wealth *= 1 + r;
    peak = Math.max(peak, wealth);
    maxDrawdown = Math.max(maxDrawdown, 1 - wealth / peak);
  }
  const years = (Date.parse(dates[dates.length - 1]) - Date.parse(dates[0])) / (365.25 * 86_400_000);
  const annualReturn = wealth ** (1 / years) - 1;
  const annualVol = stdev(rets) * Math.sqrt(TRADING_DAYS);

  let beta: number | null = null;
  if (benchmark) {
    const mr = mean(rets);
    const mb = mean(bench);
    const cov = rets.reduce((s, r, i) => s + (r - mr) * (bench[i] - mb), 0);
    const varb = bench.reduce((s, b) => s + (b - mb) ** 2, 0);
    beta = varb > 0 ? cov / varb : null;
  }

  return {
    from: dates[0],
    to: dates[dates.length - 1],
    observations: rets.length,
    annualReturn,
    annualVol,
    sharpe: riskFreeAnnual !== null && annualVol > 0 ? (annualReturn - riskFreeAnnual) / annualVol : null,
    beta,
    maxDrawdown,
    var95: Math.max(0, -quantile(rets, 0.05)),
  };
}

// ---------- DCF ----------

export type DcfInput = {
  /** Fluxo de caixa livre para a firma do último ano. */
  baseFcf: number;
  growth: number;
  years: number;
  terminalGrowth: number;
  wacc: number;
  netDebt: number;
  shares: number;
};

export type DcfResult = {
  enterpriseValue: number;
  equityValue: number;
  perShare: number;
  terminalShare: number;
};

export function dcf(i: DcfInput): DcfResult {
  if (i.wacc <= i.terminalGrowth) throw new Error("O WACC precisa ser maior que o crescimento na perpetuidade");
  if (i.shares <= 0) throw new Error("Número de ações inválido");
  if (i.baseFcf <= 0) throw new Error("O DCF exige fluxo de caixa livre positivo no ano-base");
  let pv = 0;
  let fcf = i.baseFcf;
  for (let y = 1; y <= i.years; y++) {
    fcf *= 1 + i.growth;
    pv += fcf / (1 + i.wacc) ** y;
  }
  const terminal = (fcf * (1 + i.terminalGrowth)) / (i.wacc - i.terminalGrowth) / (1 + i.wacc) ** i.years;
  const enterpriseValue = pv + terminal;
  const equityValue = enterpriseValue - i.netDebt;
  return { enterpriseValue, equityValue, perShare: equityValue / i.shares, terminalShare: terminal / enterpriseValue };
}

/** Valor por ação para WACC ±1 p.p. × perpetuidade ±0,5 p.p. (null quando WACC <= g). */
export function dcfSensitivity(i: DcfInput) {
  const waccs = [-0.02, -0.01, 0, 0.01, 0.02].map(d => i.wacc + d);
  const growths = [-0.01, -0.005, 0, 0.005, 0.01].map(d => i.terminalGrowth + d);
  return {
    waccs,
    growths,
    grid: waccs.map(wacc =>
      growths.map(terminalGrowth => (wacc > terminalGrowth ? dcf({ ...i, wacc, terminalGrowth }).perShare : null))
    ),
  };
}

// ---------- Fusão: acréscimo/diluição ----------

export type MergerInput = {
  acquirer: { netIncome: number; shares: number; price: number };
  /** Valores do alvo já convertidos para a moeda da adquirente. */
  target: { netIncome: number; shares: number; price: number };
  premium: number;
  /** Fração paga em ações; o restante é caixa financiado por dívida nova. */
  stockPct: number;
  costOfDebt: number;
  taxRate: number;
  /** Sinergias anuais antes de impostos. */
  synergies: number;
  fees: number;
};

export function mergerModel(i: MergerInput) {
  const offerPrice = i.target.price * (1 + i.premium);
  const equityPurchase = offerPrice * i.target.shares;
  const newShares = (equityPurchase * i.stockPct) / i.acquirer.price;
  const newDebt = equityPurchase * (1 - i.stockPct) + i.fees;
  const proFormaNetIncome =
    i.acquirer.netIncome +
    i.target.netIncome +
    (i.synergies - newDebt * i.costOfDebt) * (1 - i.taxRate);
  const proFormaShares = i.acquirer.shares + newShares;
  const standaloneEps = i.acquirer.netIncome / i.acquirer.shares;
  const proFormaEps = proFormaNetIncome / proFormaShares;
  // Sinergia extra que zera a diluição
  const breakevenSynergies =
    i.synergies + (standaloneEps * proFormaShares - proFormaNetIncome) / (1 - i.taxRate);
  return {
    offerPrice,
    equityPurchase,
    newShares,
    newDebt,
    standaloneEps,
    proFormaEps,
    // Variação percentual de LPA só tem sentido partindo de lucro positivo
    accretion: standaloneEps > 0 ? proFormaEps / standaloneEps - 1 : null,
    targetOwnership: newShares / proFormaShares,
    breakevenSynergies: Math.max(0, breakevenSynergies),
  };
}

/** Lê número digitado no padrão brasileiro: "1.234,56", "250.000.000" e "1.000" (mil). Também aceita "12.5". */
export function parseNumber(text: string): number | null {
  const t = text.trim().replace(/\s/g, "");
  if (!/\d/.test(t)) return null;
  const thousands = /^-?[1-9]\d{0,2}(\.\d{3})+$/.test(t);
  const n = Number(t.includes(",") || thousands ? t.replace(/\./g, "").replace(",", ".") : t);
  return Number.isFinite(n) ? n : null;
}
