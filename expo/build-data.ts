import { mkdirSync, writeFileSync } from "fs";
import path from "path";
import { cvmFilings, cvmFundamentals, loadTickers, type CvmFundamentals, type Filing } from "../server/market/cvm";
import { mapLimit, NotFoundError } from "../server/market/http";
import { getMacro, getRates } from "../server/market/macro";
import { secFundamentals, secUniverseFilings } from "../server/market/sec";
import { SEC_CIKS } from "../server/market/universe";

/**
 * Baixa as fontes oficiais e grava os arquivos servidos pelo site.
 * Qualquer fonte vazia interrompe a publicação: o site anterior continua no ar em vez de perder dados.
 */
const OUT = path.resolve(import.meta.dirname, "data");
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

function save(file: string, value: unknown, count: number, min: number) {
  if (count < min) throw new Error(`${file}: só ${count} registros, esperado ao menos ${min}`);
  const text = JSON.stringify(value);
  writeFileSync(path.join(OUT, file), text);
  console.log(`${file}: ${count} registros, ${(text.length / 1024).toFixed(0)} KB`);
}

/** Um ano de operações, 90 dias dos demais fatos e sempre os 15 últimos de cada empresa. */
function trim(list: Filing[]): Filing[] {
  const seen = new Map<string, number>();
  return list.filter(f => {
    const key = f.ticker ?? f.company;
    const n = (seen.get(key) ?? 0) + 1;
    seen.set(key, n);
    return f.date >= daysAgo(90) || (f.isDeal && f.date >= daysAgo(365)) || (f.ticker !== null && n <= 15);
  });
}

async function brazil() {
  const tickers = await loadTickers();
  const companies: Record<string, CvmFundamentals> = {};
  const used: Record<string, string> = {};
  for (const [ticker, cnpj] of Array.from(tickers)) {
    try {
      companies[cnpj] ??= await cvmFundamentals(ticker);
      used[ticker] = cnpj;
    } catch (error) {
      if (!(error instanceof NotFoundError)) throw error;
    }
  }
  save("br.json", { tickers: used, companies }, Object.keys(companies).length, 250);
  const filings = trim(await cvmFilings());
  save("filings-br.json", filings, filings.length, 500);
}

async function usa() {
  const out: Record<string, unknown> = {};
  await mapLimit(Object.keys(SEC_CIKS), 3, async t => {
    try {
      out[t] = await secFundamentals(t);
    } catch (error) {
      if (!(error instanceof NotFoundError)) throw error;
      console.log(`SEC ${t}: ${error.message}`);
    }
  });
  save("us.json", out, Object.keys(out).length, 45);
  const filings = trim(await secUniverseFilings());
  save("filings-us.json", filings, filings.length, 200);
}

async function rates() {
  const [macro, report] = await Promise.all([getMacro(), getRates()]);
  save("macro.json", macro, macro.length, 10);
  save("rates.json", report, report.curve.length, 10);
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  await Promise.all([brazil(), usa(), rates()]);
  save("meta.json", { generatedAt: Date.now() }, 1, 1);
}

main().then(() => process.exit(0), error => {
  console.error(error);
  process.exit(1);
});
