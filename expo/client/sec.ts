import type { Filing } from "../../server/market/cvm";
import { NotFoundError } from "../../server/market/http";
import type { secFundamentals as original } from "../../server/market/sec";
import { loadData } from "./data";

export type UsData = Record<string, Awaited<ReturnType<typeof original>>>;

export async function secFundamentals(ticker: string) {
  const found = (await loadData<UsData>("SEC EDGAR", "us.json"))[ticker];
  if (!found) throw new NotFoundError(`Sem balanços da SEC para ${ticker} nesta versão`);
  return found;
}

export const secUniverseFilings = () => loadData<Filing[]>("SEC EDGAR", "filings-us.json");
export const secFilings = async (ticker: string) => (await secUniverseFilings()).filter(f => f.ticker === ticker);
