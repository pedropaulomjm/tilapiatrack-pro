/** Formato único de demonstrações, venham da CVM ou da SEC. Valores em unidades da moeda (não em milhares). */

export type Period = {
  /** Fim do período (AAAA-MM-DD). */
  end: string;
  revenue: number | null;
  ebit: number | null;
  da: number | null;
  ebitda: number | null;
  /** Lucro atribuível aos controladores. */
  netIncome: number | null;
  cfo: number | null;
  capex: number | null;
};

export type Balance = {
  end: string;
  totalAssets: number | null;
  cash: number | null;
  debt: number | null;
  equity: number | null;
  minorities: number | null;
};

export type Statements = {
  company: string;
  currency: string;
  source: string;
  sourceUrl: string;
  annual: Period[];
  /** Últimos 12 meses; igual ao último exercício quando não há trimestral mais novo. */
  ltm: Period | null;
  balance: Balance | null;
  notes: string[];
};

export type Multiples = {
  price: number;
  priceCurrency: string;
  shares: number | null;
  marketCap: number | null;
  enterpriseValue: number | null;
  netDebt: number | null;
  fcf: number | null;
  pe: number | null;
  pb: number | null;
  evEbitda: number | null;
  evRevenue: number | null;
  netDebtEbitda: number | null;
  roe: number | null;
  ebitdaMargin: number | null;
  netMargin: number | null;
  fcfYield: number | null;
};

const FLOW_KEYS = ["revenue", "ebit", "da", "netIncome", "cfo", "capex"] as const;
export type Flows = Record<(typeof FLOW_KEYS)[number], number | null>;

export function withEbitda(end: string, f: Flows): Period {
  return { end, ...f, ebitda: f.ebit !== null && f.da !== null ? f.ebit + f.da : null };
}

/** LTM = último exercício + acumulado do ano corrente − mesmo acumulado do ano anterior. */
export function rollLtm(fy: Flows, ytd: Flows, prior: Flows): Flows {
  const out = {} as Flows;
  for (const k of FLOW_KEYS) {
    const [a, b, c] = [fy[k], ytd[k], prior[k]];
    out[k] = a !== null && b !== null && c !== null ? a + b - c : null;
  }
  return out;
}

const ratio = (a: number | null, b: number | null) => (a !== null && b !== null && b !== 0 ? a / b : null);
/** Múltiplos sobre lucro ou EBITDA negativo não têm leitura econômica. */
const multiple = (a: number | null, b: number | null) => (b !== null && b > 0 ? ratio(a, b) : null);

export function computeMultiples(
  s: Statements,
  price: number,
  priceCurrency: string,
  shares: number | null,
  marketCap: number | null
): Multiples {
  const { ltm, balance: b } = s;
  const netDebt = b && b.debt !== null && b.cash !== null ? b.debt - b.cash : null;
  const enterpriseValue = marketCap !== null && netDebt !== null ? marketCap + netDebt + (b?.minorities ?? 0) : null;
  const fcf = ltm && ltm.cfo !== null && ltm.capex !== null ? ltm.cfo - ltm.capex : null;
  return {
    price,
    priceCurrency,
    shares,
    marketCap,
    enterpriseValue,
    netDebt,
    fcf,
    pe: multiple(marketCap, ltm?.netIncome ?? null),
    pb: multiple(marketCap, b?.equity ?? null),
    evEbitda: multiple(enterpriseValue, ltm?.ebitda ?? null),
    evRevenue: multiple(enterpriseValue, ltm?.revenue ?? null),
    netDebtEbitda: multiple(netDebt, ltm?.ebitda ?? null),
    roe: multiple(ltm?.netIncome ?? null, b?.equity ?? null),
    ebitdaMargin: multiple(ltm?.ebitda ?? null, ltm?.revenue ?? null),
    netMargin: multiple(ltm?.netIncome ?? null, ltm?.revenue ?? null),
    fcfYield: ratio(fcf, marketCap),
  };
}
