import { cached, get, NotFoundError, track } from "./http";
import { rollLtm, withEbitda, type Balance, type Flows, type Statements } from "./fundamentals";
import { eachCsvRow } from "./zip";

/** Dados abertos da CVM: demonstrações (DFP/ITR), tickers (FCA) e fatos relevantes (IPE). */
const SOURCE = "CVM";
const BASE = "https://dados.cvm.gov.br/dados/CIA_ABERTA/DOC";
const DAY = 24 * 3_600_000;

async function download(kind: string, year: number): Promise<Buffer | null> {
  const k = kind.toLowerCase();
  try {
    const res = await get(`${BASE}/${kind}/DADOS/${k}_cia_aberta_${year}.zip`, { timeoutMs: 120_000 });
    return Buffer.from(await res.arrayBuffer());
  } catch (error) {
    if (error instanceof NotFoundError) return null; // ano ainda não publicado
    throw error;
  }
}

// ---------- Demonstrações ----------

type Snapshot = {
  /** Fluxos por início do período ("cur" = exercício atual, "prev" = comparativo do ano anterior). */
  cur: Flows;
  prev: Flows;
  curStart: string;
  balance: Balance;
  shares: { on: number; pn: number } | null;
  /** Por que o número de ações foi descartado, se foi. */
  sharesNote: string | null;
};
type Company = { cnpj: string; name: string; dfp: Map<string, Snapshot>; itr: Map<string, Snapshot> };

const emptyFlows = (): Flows => ({ revenue: null, ebit: null, da: null, netIncome: null, cfo: null, capex: null });

type Raw = {
  name: string;
  version: number;
  /** chave: ordem|início|métrica */
  flows: Map<string, number>;
  bal: Map<string, number>;
  shares: { on: number; pn: number } | null;
};

/**
 * Traduz conta CVM -> métrica. O código sozinho não basta: em bancos e seguradoras os mesmos
 * códigos têm outro significado, por isso a descrição também é conferida.
 */
export function mapAccount(statement: string, code: string, desc: string): string | null {
  const d = desc.trim().toLowerCase();
  switch (statement) {
    case "DRE":
      if (code === "3.01") return "revenue";
      if (/^3\.99\.01\.\d\d$/.test(code)) return "eps";
      if (code === "3.05" && d.startsWith("resultado antes do resultado financeiro")) return "ebit";
      if (/^3\.\d\d$/.test(code) && /^lucro.*(consolidado do per[ií]odo)$/.test(d)) return "netTotal";
      if (/^3\.\d\d\.01$/.test(code) && /^atribu[ií]do.*controladora/.test(d)) return "netIncome";
      return null;
    case "DVA":
      return code === "7.04.01" && d.startsWith("deprecia") ? "da" : null;
    case "DFC_MI":
      if (code === "6.01") return "cfo";
      return /^6\.02\.\d\d$/.test(code) &&
        /imobilizado|intang[ií]ve/.test(d) &&
        !/venda|aliena|baixa|recebi|receb|obra/.test(d)
        ? "capex"
        : null;
    case "BPA":
      if (code === "1") return "totalAssets";
      if (code === "1.01.01" && d.startsWith("caixa")) return "cash";
      if (code === "1.01.02" && d.startsWith("aplica")) return "cash";
      return null;
    case "BPP":
      if ((code === "2.01.04" || code === "2.02.01") && d.startsWith("empréstimos e financiamentos")) return "debt";
      if (/^2\.\d\d$/.test(code) && d.startsWith("patrimônio líquido")) return "equity";
      if (/^2\.\d\d\.\d\d$/.test(code) && /^participação dos acionistas não controladores/.test(d)) return "minorities";
      return null;
    default:
      return null;
  }
}

/**
 * Muitas companhias informam o número de ações em milhares sem indicar isso. Lucro ÷ LPA revela a
 * escala certa; se não bater com nenhuma das duas, é melhor não ter valor de mercado do que ter um errado.
 */
export function checkShares(
  shares: { on: number; pn: number } | null,
  netIncome: number | null,
  eps: number | null
): { shares: { on: number; pn: number } | null; sharesNote: string | null } {
  const total = shares ? shares.on + shares.pn : 0;
  if (!shares || total <= 0) return { shares: null, sharesNote: "Número de ações não informado: sem valor de mercado." };
  if (!netIncome || !eps) {
    return { shares: null, sharesNote: "Número de ações não pôde ser conferido com o lucro por ação: sem valor de mercado." };
  }
  const q = netIncome / eps / total;
  if (q > 0.4 && q < 2.6) return { shares, sharesNote: null };
  if (q > 400 && q < 2600) return { shares: { on: shares.on * 1000, pn: shares.pn * 1000 }, sharesNote: null };
  return { shares: null, sharesNote: "Número de ações diverge do lucro por ação informado: sem valor de mercado." };
}

async function loadStatements(kind: "DFP" | "ITR", year: number, companies: Map<string, Company>): Promise<void> {
  const buf = await download(kind, year);
  if (!buf) return;
  const k = kind.toLowerCase();
  const raws = new Map<string, Raw>();
  const at = (cnpj: string, end: string, version: number, name: string): Raw | null => {
    const key = `${cnpj}|${end}`;
    let r = raws.get(key);
    if (r && r.version > version) return null;
    if (!r || r.version < version) {
      r = { name, version, flows: new Map(), bal: new Map(), shares: null };
      raws.set(key, r);
    }
    return r;
  };

  for (const st of ["DRE", "DVA", "DFC_MI", "BPA", "BPP"]) {
    await eachCsvRow(buf, `${k}_cia_aberta_${st}_con_${year}.csv`, col => {
      const metric = mapAccount(st, col("CD_CONTA"), col("DS_CONTA"));
      if (!metric) return;
      const order = col("ORDEM_EXERC");
      const isBalance = st === "BPA" || st === "BPP";
      const current = order.startsWith("Ú");
      if (isBalance && !current) return;
      const r = at(col("CNPJ_CIA"), col("DT_REFER"), Number(col("VERSAO")), col("DENOM_CIA"));
      if (!r) return;
      const raw = Number(col("VL_CONTA"));
      if (!Number.isFinite(raw)) return;
      const which = current ? "cur" : "prev";
      if (metric === "eps") {
        // LPA vem em reais por ação, sem escala; basta a primeira classe informada
        const key = `${which}|${col("DT_INI_EXERC")}|eps`;
        if (raw !== 0 && !r.flows.has(key)) r.flows.set(key, raw);
        return;
      }
      const value = raw * (col("ESCALA_MOEDA") === "MIL" ? 1000 : 1);
      if (isBalance) r.bal.set(metric, (r.bal.get(metric) ?? 0) + value);
      else {
        const key = `${which}|${col("DT_INI_EXERC")}|${metric}`;
        r.flows.set(key, (r.flows.get(key) ?? 0) + value);
      }
    });
  }
  await eachCsvRow(buf, `${k}_cia_aberta_composicao_capital_${year}.csv`, col => {
    const r = raws.get(`${col("CNPJ_CIA")}|${col("DT_REFER")}`);
    if (!r || Number(col("VERSAO")) !== r.version) return;
    const n = (c: string) => Number(col(c)) || 0;
    r.shares = {
      on: n("QT_ACAO_ORDIN_CAP_INTEGR") - n("QT_ACAO_ORDIN_TESOURO"),
      pn: n("QT_ACAO_PREF_CAP_INTEGR") - n("QT_ACAO_PREF_TESOURO"),
    };
  });

  Array.from(raws).forEach(([key, r]) => {
    const [cnpj, end] = key.split("|");
    const side = (which: "cur" | "prev"): { start: string; flows: Flows; eps: number | null } => {
      // ITR traz trimestre e acumulado: o acumulado é o que começa antes
      const start = Array.from(r.flows.keys())
        .filter(x => x.startsWith(`${which}|`))
        .map(x => x.split("|")[1])
        .sort()[0] ?? "";
      const v = (m: string) => r.flows.get(`${which}|${start}|${m}`) ?? null;
      const da = v("da");
      const capex = v("capex");
      const attributable = v("netIncome");
      return {
        start,
        eps: v("eps"),
        flows: {
          revenue: v("revenue"),
          ebit: v("ebit"),
          da: da === null ? null : Math.abs(da),
          // Algumas companhias deixam a linha "atribuído aos controladores" zerada
          netIncome: attributable ? attributable : v("netTotal"),
          cfo: v("cfo"),
          // Sem EBIT comparável é instituição financeira: fluxo de caixa livre não se aplica
          capex: capex === null || v("ebit") === null ? null : Math.abs(capex),
        },
      };
    };
    const cur = side("cur");
    const b = (m: string) => r.bal.get(m) ?? null;
    const minorities = b("minorities");
    const equityTotal = b("equity");
    let c = companies.get(cnpj);
    if (!c) companies.set(cnpj, (c = { cnpj, name: r.name, dfp: new Map(), itr: new Map() }));
    c[kind === "DFP" ? "dfp" : "itr"].set(end, {
      cur: cur.flows,
      prev: side("prev").flows,
      curStart: cur.start,
      balance: {
        end,
        totalAssets: b("totalAssets"),
        cash: b("cash"),
        debt: b("debt"),
        equity: equityTotal === null ? null : equityTotal - (minorities ?? 0),
        minorities,
      },
      ...checkShares(r.shares, cur.flows.netIncome, cur.eps),
    });
  });
}

function loadCompanies(): Promise<Map<string, Company>> {
  return cached("cvm:companies", DAY, () =>
    track(SOURCE, async () => {
      const now = new Date();
      const y = now.getUTCFullYear();
      const companies = new Map<string, Company>();
      const jobs: Array<["DFP" | "ITR", number]> = [y - 3, y - 2, y - 1, y].map(n => ["DFP", n]);
      // No começo do ano os trimestrais mais recentes ainda estão no arquivo do ano anterior
      if (now.getUTCMonth() < 6) jobs.push(["ITR", y - 1]);
      jobs.push(["ITR", y]);
      for (const [kind, year] of jobs) await loadStatements(kind, year, companies);
      if (!companies.size) throw new Error("Nenhuma demonstração publicada");
      return companies;
    })
  );
}

/** Companhias que preencheram o código de negociação errado no formulário cadastral (ex.: "000000"). */
const TICKER_FIXES: Record<string, string> = {
  BPAC3: "30.306.294/0001-45",
  BPAC5: "30.306.294/0001-45",
  BPAC11: "30.306.294/0001-45",
  CSNA3: "33.042.730/0001-04",
  MBRF3: "03.853.896/0001-40", // ainda cadastrada como Marfrig
};

/** Ticker B3 -> CNPJ, a partir dos formulários cadastrais (só papéis ainda negociados). */
export function loadTickers(): Promise<Map<string, string>> {
  return cached("cvm:tickers", DAY, () =>
    track(SOURCE, async () => {
      const y = new Date().getUTCFullYear();
      const out = new Map<string, string>();
      for (const year of [y - 1, y]) {
        const buf = await download("FCA", year);
        if (!buf) continue;
        await eachCsvRow(buf, `fca_cia_aberta_valor_mobiliario_${year}.csv`, col => {
          const t = col("Codigo_Negociacao").trim().toUpperCase();
          if (/^[A-Z][A-Z0-9]{3}\d{1,2}$/.test(t) && !col("Data_Fim_Negociacao")) out.set(t, col("CNPJ_Companhia"));
        });
      }
      Object.entries(TICKER_FIXES).forEach(([t, cnpj]) => out.set(t, cnpj));
      return out;
    })
  );
}

export type CvmFundamentals = Statements & {
  shares: { on: number; pn: number } | null;
  /** Tickers da mesma companhia, para precificar cada classe de ação. */
  tickers: string[];
};

export function buildCvmStatements(c: Pick<Company, "cnpj" | "name" | "dfp" | "itr">): Statements & { shares: { on: number; pn: number } | null } {
  const notes: string[] = [];
  const ends = Array.from(c.dfp.keys()).sort();
  const lastFy = ends.at(-1);
  const annual = ends.map(e => withEbitda(e, c.dfp.get(e)!.cur));
  const lastItr = Array.from(c.itr.keys()).sort().at(-1);
  let ltm = annual.at(-1) ?? null;
  let latest = lastFy ? c.dfp.get(lastFy)! : null;

  if (lastFy && lastItr && lastItr > lastFy) {
    const q = c.itr.get(lastItr)!;
    latest = q;
    const gapDays = (Date.parse(q.curStart) - Date.parse(lastFy)) / 86_400_000;
    if (gapDays > 0 && gapDays <= 5) ltm = withEbitda(lastItr, rollLtm(c.dfp.get(lastFy)!.cur, q.cur, q.prev));
    else notes.push(`12 meses não calculados: o ITR de ${lastItr} não é sequência do exercício encerrado em ${lastFy}.`);
  }
  if (ltm && ltm.ebit === null) notes.push("Sem EBIT comparável no plano de contas (típico de bancos e seguradoras): EBITDA e EV/EBITDA não se aplicam.");
  if (latest?.sharesNote) notes.push(latest.sharesNote);
  if (ltm?.capex != null) notes.push("Capex identificado pela descrição das linhas da DFC; confira na demonstração original.");
  return {
    company: c.name,
    currency: "BRL",
    source: "CVM (DFP/ITR consolidados)",
    sourceUrl: "https://dados.cvm.gov.br/group/companhias",
    annual,
    ltm,
    balance: latest?.balance ?? null,
    notes,
    shares: latest?.shares ?? null,
  };
}

export async function cvmFundamentals(ticker: string): Promise<CvmFundamentals> {
  const [tickers, companies] = await Promise.all([loadTickers(), loadCompanies()]);
  if (/^.{4}3[2-5]$/.test(ticker)) {
    throw new NotFoundError(`${ticker} é um BDR: consulte o emissor no exterior (ex.: JBS em vez de JBSS32)`);
  }
  const cnpj = tickers.get(ticker);
  const c = cnpj ? companies.get(cnpj) : undefined;
  if (!c) throw new NotFoundError(`A CVM não tem demonstrações consolidadas para ${ticker}`);
  return {
    ...buildCvmStatements(c),
    tickers: Array.from(tickers).filter(([, id]) => id === cnpj).map(([t]) => t),
  };
}

// ---------- Fatos relevantes ----------

export type Filing = {
  id: string;
  date: string;
  company: string;
  ticker: string | null;
  category: string;
  subject: string;
  url: string;
  isDeal: boolean;
  source: string;
};

const DEAL =
  /aquisi[cç]|aliena[cç]|incorpora[cç]|\bfus[aã]o\b|\bcis[aã]o\b|combina[cç][aã]o de neg|oferta p[uú]blica (volunt|de aquisi|unificada)|\bopa\b|controle acion|(mudan[cç]a|transfer[eê]ncia|bloco) de controle|joint venture|desinvest|\bvenda d|\bcompra d|n[aã]o vinculante|\bm&a\b|associa[cç][aã]o entre/i;
const NOT_DEAL =
  /recompra|pr[oó]pria (companhia|emiss)|emiss[aã]o da pr[oó]pria|participa[cç][aã]o (acion[aá]ria )?relevante|debêntures|incorporador|incorporação imobili|tesouraria|securitiza|energia el[eé]trica/i;

export function isDealSubject(subject: string): boolean {
  return DEAL.test(subject) && !NOT_DEAL.test(subject);
}

export async function cvmFilings(): Promise<Filing[]> {
  return cached("cvm:filings", 60 * 60_000, () =>
    track(SOURCE, async () => {
      const tickers = await loadTickers().catch(() => new Map<string, string>());
      const byCnpj = new Map<string, string>();
      Array.from(tickers).forEach(([t, id]) => {
        // Prefere a classe mais líquida para exibição: PN, depois ON
        const prev = byCnpj.get(id);
        if (!prev || t.endsWith("4") || (t.endsWith("3") && !prev.endsWith("4"))) byCnpj.set(id, t);
      });
      const y = new Date().getUTCFullYear();
      const out: Filing[] = [];
      for (const year of [y - 1, y]) {
        const buf = await download("IPE", year);
        if (!buf) continue;
        await eachCsvRow(buf, `ipe_cia_aberta_${year}.csv`, col => {
          const category = col("Categoria");
          if (category !== "Fato Relevante" && category !== "Comunicado ao Mercado") return;
          const subject = col("Assunto").replace(/&gt|&lt|[<>]/g, "").replace(/^[=\s]+|\|\|/g, " ").trim();
          const url = col("Link_Download");
          if (!url.startsWith("https://")) return;
          out.push({
            id: col("Protocolo_Entrega"),
            date: col("Data_Entrega"),
            company: col("Nome_Companhia"),
            ticker: byCnpj.get(col("CNPJ_Companhia")) ?? null,
            category,
            subject: subject || col("Tipo") || category,
            url,
            isDeal: isDealSubject(subject),
            source: SOURCE,
          });
        });
      }
      return out.sort((a, b) => b.date.localeCompare(a.date));
    })
  );
}
