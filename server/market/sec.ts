import { cached, get, mapLimit, NotFoundError, track } from "./http";
import type { Filing } from "./cvm";
import { withEbitda, type Balance, type Flows, type Statements } from "./fundamentals";
import { SEC_CIKS } from "./universe";

const SOURCE = "SEC EDGAR";
const DAY_MS = 86_400_000;

/** A SEC pede um contato no User-Agent; configure SEC_USER_AGENT ("Empresa contato@empresa.com"). */
const userAgent = () => process.env.SEC_USER_AGENT || "MarketTerminal/1.0";

async function secJson(url: string): Promise<any> {
  return track(SOURCE, async () => (await get(url, { userAgent: userAgent(), timeoutMs: 30_000 })).json());
}

/** Lista completa de tickers só com SEC_USER_AGENT: www.sec.gov recusa clientes sem contato. */
async function cikFor(ticker: string): Promise<number> {
  if (SEC_CIKS[ticker]) return SEC_CIKS[ticker];
  if (process.env.SEC_USER_AGENT) {
    const all = await cached("sec:tickers", DAY_MS, async () => {
      const rows = Object.values(await secJson("https://www.sec.gov/files/company_tickers.json")) as any[];
      return new Map<string, number>(rows.map(r => [r.ticker, r.cik_str]));
    });
    const cik = all.get(ticker);
    if (cik) return cik;
    throw new NotFoundError(`${ticker} não está cadastrado na SEC`);
  }
  throw new NotFoundError(`Sem balanços para ${ticker}: configure SEC_USER_AGENT para cobrir todos os emissores da SEC`);
}

type Fact = { start?: string; end: string; val: number; form: string; filed: string };
const days = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / DAY_MS;

const TAGS = {
  revenue: ["RevenueFromContractWithCustomerExcludingAssessedTax", "Revenues", "RevenuesNetOfInterestExpense", "RevenueFromContractWithCustomerIncludingAssessedTax", "SalesRevenueNet", "Revenue"],
  ebit: ["OperatingIncomeLoss", "ProfitLossFromOperatingActivities"],
  da: ["DepreciationDepletionAndAmortization", "DepreciationAmortizationAndAccretionNet", "DepreciationAndAmortization", "DepreciationAmortizationAndOther", "DepreciationAmortizationAndImpairment", "OtherDepreciationAndAmortization", "AdjustmentsForDepreciationAndAmortisationExpense"],
  netIncome: ["NetIncomeLoss", "ProfitLossAttributableToOwnersOfParent", "ProfitLoss"],
  cfo: ["NetCashProvidedByUsedInOperatingActivities", "CashFlowsFromUsedInOperatingActivities"],
  capex: ["PaymentsToAcquirePropertyPlantAndEquipment", "PaymentsToAcquireProductiveAssets", "PurchaseOfPropertyPlantAndEquipmentClassifiedAsInvestingActivities"],
} as const;

export function buildSecStatements(facts: any, today = new Date().toISOString().slice(0, 10)): Statements & { shares: number | null } {
  // Quem migrou de US GAAP para IFRS mantém os dois blocos: vale o que tem o balanço mais novo
  const lastAssets = (name: string) =>
    Object.values((facts.facts?.[name]?.Assets?.units ?? {}) as Record<string, Fact[]>).flat().map(f => f.end).sort().at(-1) ?? "";
  const ifrs = lastAssets("ifrs-full") > lastAssets("us-gaap");
  const ns = facts.facts?.[ifrs ? "ifrs-full" : "us-gaap"] ?? {};
  const newestBalance = lastAssets(ifrs ? "ifrs-full" : "us-gaap");
  if (!newestBalance || days(newestBalance, today) > 460) {
    throw new NotFoundError("A SEC não tem demonstrações recentes em XBRL para este emissor");
  }
  const notes: string[] = [];

  const units: string[] = Object.keys((ns.Assets ?? ns.StockholdersEquity ?? ns.Equity)?.units ?? {});
  const currency = units.includes("USD") ? "USD" : units[0];
  if (!currency) throw new NotFoundError("A SEC não tem demonstrações em XBRL para este emissor");

  /** Fatos de um conceito, um por período, ficando com o arquivamento mais recente (reapresentações). */
  const series = (tag: string): Fact[] => {
    const rows: Fact[] = ns[tag]?.units?.[currency] ?? [];
    const byPeriod = new Map<string, Fact>();
    for (const r of rows) {
      if (!/^(10-K|10-Q|20-F|40-F|6-K)/.test(r.form)) continue;
      const k = `${r.start ?? ""}|${r.end}`;
      const prev = byPeriod.get(k);
      if (!prev || r.filed >= prev.filed) byPeriod.set(k, r);
    }
    return Array.from(byPeriod.values());
  };
  const isYear = (f: Fact) => !!f.start && days(f.start, f.end) > 340 && days(f.start, f.end) < 385;

  type Test = (f: Fact) => boolean;
  type Reader = (test: Test) => number | null;
  const keys = Object.keys(TAGS) as Array<keyof typeof TAGS>;
  const readers = {} as Record<keyof typeof TAGS, Reader[]>;
  const reader = (tag: string): Reader | null => {
    const s = series(tag);
    return s.length ? test => s.find(test)?.val ?? null : null;
  };
  keys.forEach(k => {
    readers[k] = TAGS[k].map(reader).filter((x): x is Reader => x !== null);
  });
  // Quem não reporta D&A somada informa depreciação e amortização de intangíveis em separado
  const dep = reader("Depreciation");
  const amort = reader("AmortizationOfIntangibleAssets");
  if (dep && amort) {
    readers.da.push(test => {
      const [x, y] = [dep(test), amort(test)];
      return x !== null && y !== null ? x + y : null;
    });
  }
  // Banco: captar e emprestar passa pelo caixa operacional, então fluxo de caixa livre não se aplica
  if (series("Deposits").some(f => f.end === newestBalance)) readers.capex = [];
  const best = (k: keyof typeof TAGS, values: Array<number | null>): number | null => {
    const v = values.filter((x): x is number => x !== null);
    if (!v.length) return null;
    // "Receita de contratos com clientes" pode ser só parte do total: a receita total é a maior
    return k === "revenue" ? Math.max(...v) : v[0];
  };
  const flows = (test: Test): Flows =>
    Object.fromEntries(keys.map(k => [k, best(k, readers[k].map(read => read(test)))])) as Flows;
  /** Soma e subtrai períodos sempre dentro do mesmo conceito, nunca misturando conceitos. */
  const ltmFlows = (fy: Test, ytd: Test, prior: Test): Flows =>
    Object.fromEntries(
      keys.map(k => [
        k,
        best(k, readers[k].map(read => {
          const [a, b, c] = [read(fy), read(ytd), read(prior)];
          return a !== null && b !== null && c !== null ? a + b - c : null;
        })),
      ])
    ) as Flows;

  // O calendário de períodos vem do lucro líquido, reportado por todo emissor
  const calendar = TAGS.netIncome.flatMap(series);
  const fyEnds = Array.from(new Set(calendar.filter(f => isYear(f) && /^(10-K|20-F|40-F)/.test(f.form)).map(f => f.end))).sort().slice(-5);
  const annual = fyEnds.map(end => withEbitda(end, flows(f => isYear(f) && f.end === end)));
  const lastFy = fyEnds.at(-1);
  let ltm = annual.at(-1) ?? null;
  if (lastFy) {
    const ytd = calendar
      .filter(f => f.start && f.end > lastFy && days(lastFy, f.start) >= 0 && days(lastFy, f.start) <= 7)
      .sort((a, b) => a.end.localeCompare(b.end))
      .at(-1);
    if (ytd) {
      const len = days(ytd.start!, ytd.end);
      ltm = withEbitda(
        ytd.end,
        ltmFlows(
          f => isYear(f) && f.end === lastFy,
          f => f.start === ytd.start && f.end === ytd.end,
          f => !!f.start && Math.abs(days(f.start, f.end) - len) <= 8 && Math.abs(days(f.end, ytd.end) - 365) <= 10
        )
      );
    }
  }

  // Balanço: só valores da data mais recente, para não misturar trimestres
  const end = series("Assets").map(f => f.end).sort().at(-1);
  const instant = (tag: string) => series(tag).find(f => !f.start && f.end === end)?.val ?? null;
  const first = (...tags: string[]) => tags.map(instant).find(v => v !== null) ?? null;
  const sum = (...xs: Array<number | null>) => (xs.some(x => x !== null) ? xs.reduce<number>((a, x) => a + (x ?? 0), 0) : null);
  let balance: Balance | null = null;
  if (end) {
    const longTerm =
      first("LongTermDebt") ??
      sum(
        first("LongTermDebtNoncurrent", "LongTermDebtAndCapitalLeaseObligations", "NoncurrentPortionOfNoncurrentBorrowings"),
        first("LongTermDebtCurrent", "LongTermDebtAndCapitalLeaseObligationsCurrent", "CurrentPortionOfNoncurrentBorrowings")
      );
    balance = {
      end,
      totalAssets: instant("Assets"),
      cash: sum(
        first("CashAndCashEquivalentsAtCarryingValue", "CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents", "CashAndCashEquivalents"),
        first("MarketableSecuritiesCurrent", "ShortTermInvestments", "AvailableForSaleSecuritiesDebtSecuritiesCurrent")
      ),
      debt: longTerm === null ? null : sum(longTerm, first("CommercialPaper", "ShortTermBorrowings")),
      equity: first("StockholdersEquity", "EquityAttributableToOwnersOfParent"),
      minorities: first("MinorityInterest", "NoncontrollingInterests"),
    };
    if (balance.debt === null) notes.push("Dívida total não encontrada em XBRL: EV e múltiplos de EV não foram calculados.");
  }

  // Ações em circulação da capa do relatório; emissores com várias classes não informam o total ali
  const cover: Fact[] = facts.facts?.dei?.EntityCommonStockSharesOutstanding?.units?.shares ?? [];
  const recent = cover.slice().sort((a, b) => a.end.localeCompare(b.end)).at(-1);
  const newest = end ?? "";
  let shares: number | null = recent && days(newest, recent.end) > -120 ? recent.val : null;
  if (shares === null) {
    const diluted: Fact[] = ns.WeightedAverageNumberOfDilutedSharesOutstanding?.units?.shares ?? [];
    const d = diluted.filter(f => days(newest, f.end) > -120).sort((a, b) => a.filed.localeCompare(b.filed)).at(-1);
    if (d) {
      shares = d.val;
      notes.push("Número de ações: média ponderada diluída (o emissor tem mais de uma classe de ação).");
    }
  }
  if (ifrs) {
    shares = null; // ADR pode representar várias ações: não dá para multiplicar pelo preço do ADR
    notes.push("Emissor estrangeiro (IFRS): valor de mercado não calculado porque a razão ADR/ação não consta no XBRL.");
  }
  if (ltm && ltm.ebit !== null && ltm.da === null) notes.push("Depreciação e amortização não encontradas em XBRL: EBITDA não disponível.");
  if (ltm && ltm.ebit === null) notes.push("O emissor não reporta lucro operacional em XBRL: EBITDA e EV/EBITDA não disponíveis.");

  return { company: facts.entityName, currency, source: SOURCE, sourceUrl: "", annual, ltm, balance, notes, shares };
}

export async function secFundamentals(ticker: string) {
  const cik = await cikFor(ticker);
  return cached(`sec:facts:${cik}`, 6 * 3_600_000, async () => {
    const s = buildSecStatements(await secJson(`https://data.sec.gov/api/xbrl/companyfacts/CIK${String(cik).padStart(10, "0")}.json`));
    return { ...s, sourceUrl: `https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${cik}&type=10-` };
  });
}

const ITEMS: Record<string, string> = {
  "1.01": "Contrato relevante assinado", "1.02": "Contrato relevante encerrado", "2.01": "Aquisição ou venda de ativos concluída",
  "2.02": "Resultados", "2.03": "Nova obrigação financeira", "2.05": "Reestruturação", "2.06": "Baixa contábil",
  "3.01": "Aviso de deslistagem", "4.02": "Balanços anteriores não confiáveis", "5.01": "Mudança de controle",
  "5.02": "Mudança na administração", "5.07": "Votação de acionistas", "7.01": "Divulgação Reg FD", "8.01": "Outros eventos",
};
const DEAL_FORMS = /^(S-4|425|DEFM14A|PREM14A|SC TO-T|SC TO-C|SC 14D9)/;
const FORMS = /^(8-K|10-K|10-Q|20-F|6-K|S-4|425|DEFM14A|PREM14A|SC TO|SC 14D9)/;

export async function secFilings(ticker: string): Promise<Filing[]> {
  const cik = await cikFor(ticker);
  return cached(`sec:filings:${cik}`, 60 * 60_000, async () => {
    const d = await secJson(`https://data.sec.gov/submissions/CIK${String(cik).padStart(10, "0")}.json`);
    const r = d.filings.recent;
    return (r.form as string[]).flatMap((form, i) => {
      if (!FORMS.test(form)) return [];
      const items = (r.items[i] as string).split(",").filter(x => ITEMS[x]);
      const acc = r.accessionNumber[i] as string;
      return [{
        id: acc,
        date: r.filingDate[i],
        company: d.name,
        ticker,
        category: form,
        subject: items.map(x => ITEMS[x]).join(" · ") || r.primaryDocDescription[i] || form,
        url: `https://www.sec.gov/Archives/edgar/data/${cik}/${acc.replace(/-/g, "")}/${r.primaryDocument[i]}`,
        isDeal: DEAL_FORMS.test(form) || items.includes("2.01") || items.includes("5.01"),
        source: SOURCE,
      }];
    });
  });
}

/** Arquivamentos recentes de todos os emissores mapeados (a SEC permite até 10 requisições/s). */
export async function secUniverseFilings(): Promise<Filing[]> {
  return cached("sec:universe", 60 * 60_000, async () => {
    const lists = await mapLimit(Object.keys(SEC_CIKS), 2, async t => {
      const list = await secFilings(t).catch(() => []);
      await new Promise(r => setTimeout(r, 250));
      return list.slice(0, 40);
    });
    return lists.flat().sort((a, b) => b.date.localeCompare(a.date));
  });
}
