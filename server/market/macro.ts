import { cached, get, track } from "./http";

export type MacroPoint = { id: string; label: string; value: number; unit: string; date: string; source: string };

const BCB = "Banco Central do Brasil";
const FRED = "FRED (Fed St. Louis)";

const BCB_SERIES: Array<[number, string, string]> = [
  [432, "Selic meta", "% a.a."],
  [4389, "CDI anualizado", "% a.a."],
  [13522, "IPCA 12 meses", "%"],
  [433, "IPCA no mês", "%"],
  [1, "PTAX dólar venda", "R$"],
  [21619, "PTAX euro venda", "R$"],
];
const FRED_SERIES: Array<[string, string, string]> = [
  ["DFF", "Fed Funds efetiva", "% a.a."],
  ["DGS3MO", "Treasury 3 meses", "% a.a."],
  ["DGS2", "Treasury 2 anos", "% a.a."],
  ["DGS10", "Treasury 10 anos", "% a.a."],
];

const iso = (d: Date) => d.toISOString().slice(0, 10);
const br = (d: Date) => iso(d).split("-").reverse().join("/");

/** Último ponto até hoje: a Selic meta é publicada com datas futuras (até o próximo Copom). */
export function latestBcb(rows: Array<{ data: string; valor: string }>, today: string) {
  return rows
    .map(r => ({ date: r.data.split("/").reverse().join("-"), value: Number(r.valor) }))
    .filter(r => Number.isFinite(r.value) && r.date <= today)
    .sort((a, b) => a.date.localeCompare(b.date))
    .at(-1);
}

export async function getMacro(): Promise<MacroPoint[]> {
  return cached("macro", 30 * 60_000, async () => {
    const now = new Date();
    const from = new Date(now.getTime() - 120 * 86_400_000);
    const bcb = BCB_SERIES.map(([code, label, unit]) =>
      track(BCB, async () => {
        const url = `https://api.bcb.gov.br/dados/serie/bcdata.sgs.${code}/dados?formato=json&dataInicial=${br(from)}&dataFinal=${br(now)}`;
        const last = latestBcb((await (await get(url)).json()) as any, iso(now));
        if (!last) throw new Error(`Série ${code} vazia`);
        return { id: `BCB:${code}`, label, unit, ...last, source: BCB };
      })
    );
    const fred = FRED_SERIES.map(([id, label, unit]) =>
      track(FRED, async () => {
        const csv = await (await get(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${id}&cosd=${iso(from)}`)).text();
        const last = csv
          .trim()
          .split("\n")
          .slice(1)
          .map(l => l.trim().split(","))
          .filter(([, v]) => v && v !== "." && Number.isFinite(Number(v)))
          .at(-1);
        if (!last) throw new Error(`Série ${id} vazia`);
        return { id: `FRED:${id}`, label, unit, date: last[0], value: Number(last[1]), source: FRED };
      })
    );
    const settled = await Promise.allSettled([...bcb, ...fred]);
    const points = settled.flatMap(s => (s.status === "fulfilled" ? [s.value] : []));
    if (!points.length) throw new Error("Nenhuma fonte macro respondeu");
    return points;
  });
}

/** Taxa livre de risco anual (fração) na moeda-base; null quando não há fonte para a moeda. */
export async function riskFree(currency: string): Promise<{ rate: number; label: string } | null> {
  const id = currency === "BRL" ? "BCB:4389" : currency === "USD" ? "FRED:DGS3MO" : null;
  const point = id && (await getMacro().catch(() => [])).find(p => p.id === id);
  return point ? { rate: point.value / 100, label: point.label } : null;
}
