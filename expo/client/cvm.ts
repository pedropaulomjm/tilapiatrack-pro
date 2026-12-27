import type { CvmFundamentals, Filing } from "../../server/market/cvm";
import { NotFoundError } from "../../server/market/http";
import { loadData } from "./data";

export type { CvmFundamentals, Filing } from "../../server/market/cvm";
export type BrData = { tickers: Record<string, string>; companies: Record<string, CvmFundamentals> };

export async function cvmFundamentals(ticker: string): Promise<CvmFundamentals> {
  if (/^.{4}3[2-5]$/.test(ticker)) throw new NotFoundError(`${ticker} é um BDR: consulte o emissor no exterior (ex.: JBS em vez de JBSS32)`);
  const data = await loadData<BrData>("CVM", "br.json");
  const found = data.companies[data.tickers[ticker]];
  if (!found) throw new NotFoundError(`A CVM não tem demonstrações consolidadas para ${ticker}`);
  return found;
}

export const cvmFilings = () => loadData<Filing[]>("CVM", "filings-br.json");
