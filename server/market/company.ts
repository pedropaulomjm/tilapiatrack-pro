import { computeMultiples, type Multiples, type Statements } from "./fundamentals";
import { cvmFilings, cvmFundamentals, type Filing } from "./cvm";
import { secFilings, secFundamentals, secUniverseFilings } from "./sec";
import { normalizeSymbol } from "./universe";
import { fetchQuote, lastSplit, type Quote } from "./yahoo";

export type CompanyReport = {
  quote: Quote;
  statements: Statements | null;
  multiples: Multiples | null;
  /** Por que não há demonstrações, quando for o caso. */
  unavailable: string | null;
};

const EQUITY = new Set(["EQUITY", ""]);

async function classPrice(ticker: string): Promise<number | null> {
  return fetchQuote(`${ticker}.SA`).then(q => q.price).catch(() => null);
}

/** Preço pós-desdobramento com balanço anterior a ele daria múltiplos errados: melhor não mostrar. */
async function splitAfterBalance(symbol: string, statements: Statements): Promise<boolean> {
  const date = await lastSplit(symbol).catch(() => null);
  if (!date || !statements.balance || date <= statements.balance.end) return false;
  statements.notes.push(
    `Desdobramento, grupamento ou cisão em ${date}, depois do último balanço: valor de mercado e múltiplos omitidos até o próximo balanço.`
  );
  return true;
}

export async function companyReport(input: string): Promise<CompanyReport> {
  const symbol = normalizeSymbol(input);
  const quote = await fetchQuote(symbol);
  if (!EQUITY.has(quote.type)) return { quote, statements: null, multiples: null, unavailable: "Este ativo não é uma ação" };
  try {
    if (symbol.endsWith(".SA")) {
      const ticker = symbol.slice(0, -3);
      const { shares, tickers, ...cachedStatements } = await cvmFundamentals(ticker);
      const statements: Statements = { ...cachedStatements, notes: [...cachedStatements.notes] };
      let count: number | null = null;
      let marketCap: number | null = null;
      if (shares) {
        // Cada classe pelo seu próprio preço; PETR3 e PETR4, por exemplo, negociam em níveis diferentes
        const on = tickers.find(t => /^.{4}3$/.test(t));
        const pn = ["4", "5", "6"].map(n => tickers.find(t => t.length === 5 && t.endsWith(n))).find(Boolean);
        const [pOn, pPn] = await Promise.all([
          shares.on > 0 && on ? classPrice(on) : null,
          shares.pn > 0 && pn ? classPrice(pn) : null,
        ]);
        count = shares.on + shares.pn;
        const a = pOn ?? pPn;
        const b = pPn ?? pOn;
        if (a !== null && b !== null) {
          marketCap = shares.on * a + shares.pn * b;
          if ((shares.on > 0 && pOn === null) || (shares.pn > 0 && pPn === null)) {
            statements.notes.push("Uma das classes de ação não tem cotação: foi usada a cotação da outra classe.");
          }
        }
      }
      if (await splitAfterBalance(symbol, statements)) count = marketCap = null;
      return { quote, statements, multiples: computeMultiples(statements, quote.price, quote.currency, count, marketCap), unavailable: null };
    }
    if (!symbol.includes(".")) {
      const { shares: reported, ...cachedStatements } = await secFundamentals(symbol);
      // Cópia: as notas abaixo não podem se acumular no objeto em cache
      const statements: Statements = { ...cachedStatements, notes: [...cachedStatements.notes] };
      const shares = (await splitAfterBalance(symbol, statements)) ? null : reported;
      const sameCurrency = statements.currency === quote.currency;
      if (!sameCurrency) statements.notes.push(`Balanço em ${statements.currency} e preço em ${quote.currency}: múltiplos não calculados.`);
      const cap = shares !== null && sameCurrency ? shares * quote.price : null;
      return { quote, statements, multiples: computeMultiples(statements, quote.price, quote.currency, shares, cap), unavailable: null };
    }
    return { quote, statements: null, multiples: null, unavailable: "Demonstrações disponíveis só para emissores da CVM (Brasil) e da SEC (EUA)" };
  } catch (error) {
    return { quote, statements: null, multiples: null, unavailable: error instanceof Error ? error.message : String(error) };
  }
}

export async function companyFilings(input: string): Promise<Filing[]> {
  const symbol = normalizeSymbol(input);
  if (symbol.endsWith(".SA")) {
    const root = symbol.slice(0, 4);
    return (await cvmFilings()).filter(f => f.ticker?.startsWith(root)).slice(0, 60);
  }
  if (symbol.includes(".") || /[\^=]/.test(symbol)) return [];
  return (await secFilings(symbol)).slice(0, 60);
}

/** Toda a B3 (CVM) mais os emissores mapeados da SEC. Uma fonte fora do ar não derruba a outra. */
export async function filingsFeed(opts: { dealsOnly: boolean; query?: string; limit: number }): Promise<Filing[]> {
  const settled = await Promise.allSettled([cvmFilings(), secUniverseFilings()]);
  const ok = settled.flatMap(s => (s.status === "fulfilled" ? [s.value] : []));
  if (!ok.length) throw new Error("Nenhuma fonte de arquivamentos respondeu");
  const q = opts.query?.trim().toLowerCase();
  return ok
    .flat()
    .filter(f => (!opts.dealsOnly || f.isDeal) && (!q || `${f.company} ${f.ticker ?? ""} ${f.subject}`.toLowerCase().includes(q)))
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, opts.limit);
}
