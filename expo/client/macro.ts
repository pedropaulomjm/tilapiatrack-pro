import type { MacroPoint, RatesReport } from "../../server/market/macro";
import { loadData } from "./data";

export type { MacroPoint, RatesReport } from "../../server/market/macro";

export const getMacro = () => loadData<MacroPoint[]>("Juros e inflação", "macro.json");
export const getRates = () => loadData<RatesReport>("Juros e inflação", "rates.json");

export async function riskFree(currency: string): Promise<{ rate: number; label: string } | null> {
  const id = currency === "BRL" ? "BCB:4389" : currency === "USD" ? "FRED:DGS3MO" : null;
  const point = id && (await getMacro().catch(() => [])).find(p => p.id === id);
  return point ? { rate: point.value / 100, label: point.label } : null;
}
