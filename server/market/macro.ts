import { cached, get, mapLimit, NotFoundError, track } from "./http";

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

/** O Banco Central às vezes devolve uma página de erro em XML com status 200: tenta de novo antes de desistir. */
async function bcbRows(code: number, from: Date, to: Date): Promise<Array<{ data: string; valor: string }>> {
  const url = `https://api.bcb.gov.br/dados/serie/bcdata.sgs.${code}/dados?formato=json&dataInicial=${br(from)}&dataFinal=${br(to)}`;
  for (let attempt = 1; ; attempt++) {
    try {
      const text = await (await get(url)).text();
      if (!text.startsWith("[")) throw new Error(`Banco Central devolveu erro na série ${code}`);
      return JSON.parse(text);
    } catch (error) {
      if (attempt === 4 || error instanceof NotFoundError) throw error;
      await new Promise(r => setTimeout(r, attempt * 700));
    }
  }
}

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
        const last = latestBcb(await bcbRows(code, from, now), iso(now));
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

export type RatesReport = {
  curve: Array<{ label: string; years: number; now: number; monthAgo: number | null; yearAgo: number | null }>;
  curveDate: string;
  selic: Array<{ date: string; value: number }>;
  ipca: Array<{ date: string; value: number }>;
};

const CURVE: Array<[string, string, number]> = [
  ["DGS1MO", "1M", 1 / 12], ["DGS3MO", "3M", 0.25], ["DGS6MO", "6M", 0.5], ["DGS1", "1A", 1], ["DGS2", "2A", 2],
  ["DGS5", "5A", 5], ["DGS7", "7A", 7], ["DGS10", "10A", 10], ["DGS20", "20A", 20], ["DGS30", "30A", 30],
];

/** Curva de juros dos EUA (FRED) e histórico de Selic e IPCA (Banco Central). */
export async function getRates(): Promise<RatesReport> {
  return cached("rates", 6 * 60 * 60_000, async () => {
    const now = new Date();
    const back = (d: number) => new Date(now.getTime() - d * 86_400_000);
    const curve = await mapLimit(CURVE, 4, ([id, label, years]) =>
      track(FRED, async () => {
        const csv = await (await get(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${id}&cosd=${iso(back(400))}`)).text();
        const rows = csv.trim().split("\n").slice(1).map(l => l.trim().split(",")).filter(([, v]) => v && v !== "." && Number.isFinite(Number(v)));
        const at = (limit: string) => rows.filter(([d]) => d <= limit).at(-1);
        const last = rows.at(-1);
        if (!last) throw new Error(`Série ${id} vazia`);
        const value = (r?: string[]) => (r ? Number(r[1]) : null);
        return { label, years, now: Number(last[1]), monthAgo: value(at(iso(back(30)))), yearAgo: value(at(iso(back(365)))), date: last[0] };
      })
    );
    const bcb = (code: number) =>
      track(BCB, async () => {
        return (await bcbRows(code, back(5 * 365), now))
          .map(r => ({ date: r.data.split("/").reverse().join("-"), value: Number(r.valor) }))
          .filter(r => Number.isFinite(r.value) && r.date <= iso(now));
      });
    const [selic, ipca] = await Promise.all([bcb(432), bcb(13522)]);
    return {
      curve: curve.map(({ date: _date, ...c }) => c),
      curveDate: curve.map(c => c.date).sort()[0],
      // A meta é diária e só muda no Copom: um ponto por mês basta para o gráfico
      selic: selic.filter((r, i) => i === selic.length - 1 || selic[i + 1].date.slice(0, 7) !== r.date.slice(0, 7)),
      ipca,
    };
  });
}

/** Taxa livre de risco anual (fração) na moeda-base; null quando não há fonte para a moeda. */
export async function riskFree(currency: string): Promise<{ rate: number; label: string } | null> {
  const id = currency === "BRL" ? "BCB:4389" : currency === "USD" ? "FRED:DGS3MO" : null;
  const point = id && (await getMacro().catch(() => [])).find(p => p.id === id);
  return point ? { rate: point.value / 100, label: point.label } : null;
}
