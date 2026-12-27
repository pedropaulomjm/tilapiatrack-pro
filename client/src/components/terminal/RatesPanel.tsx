import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { Quote } from "../../../../server/marketData";
import { trpc } from "@/lib/trpc";
import { axis, chartTooltip, day, Legend, Message, num, Panel, price, RangeBar, signed, Stat, tone } from "./ui";

const CURVES = [["now", "Atual", "#f59e0b"], ["monthAgo", "Há 1 mês", "#38bdf8"], ["yearAgo", "Há 1 ano", "#a3a3a3"]] as const;
const percent = (v: number) => `${num(v)}%`;

export function RatesPanel({ quotes, onSelect }: { quotes: Quote[]; onSelect: (s: string) => void }) {
  const rates = trpc.terminal.rates.useQuery(undefined, { staleTime: 60 * 60_000, retry: 1 });
  const r = rates.data;
  const at = (label: string) => r?.curve.find(c => c.label === label)?.now ?? null;
  const spread = at("10A") !== null && at("2A") !== null ? (at("10A")! - at("2A")!) * 100 : null;
  const selic = r?.selic.at(-1)?.value ?? null;
  const ipca = r?.ipca.at(-1);
  // Juro real ex-post: Selic atual descontada do IPCA de 12 meses
  const real = selic !== null && ipca ? ((1 + selic / 100) / (1 + ipca.value / 100) - 1) * 100 : null;
  const inflation = new Map(r?.ipca.map(p => [p.date.slice(0, 7), p.value]));
  const brazil = r?.selic.map(p => ({ month: p.date.slice(0, 7), selic: p.value, ipca: inflation.get(p.date.slice(0, 7)) ?? null }));
  const month = (m: string) => m.split("-").reverse().join("/");

  return (
    <div className="space-y-2">
      {rates.error && <Message error>{rates.error.message}</Message>}
      <div className="grid grid-cols-2 gap-1 bg-neutral-950 sm:grid-cols-5">
        <Stat label="Selic meta" value={selic === null ? "—" : percent(selic)} />
        <Stat label={`IPCA 12 meses${ipca ? `, ${month(ipca.date.slice(0, 7))}` : ""}`} value={ipca ? percent(ipca.value) : "—"} />
        <Stat label="Juro real (Selic sobre IPCA)" value={real === null ? "—" : percent(real)} />
        <Stat label="Treasury 10 anos" value={at("10A") === null ? "—" : percent(at("10A")!)} />
        <Stat label="Inclinação 10A menos 2A" value={spread === null ? "—" : `${signed(spread, n => num(n, 0))} pb`} className={tone(spread)} />
      </div>
      <div className="grid grid-cols-1 gap-2 xl:grid-cols-2">
        <Panel title="Curva de juros dos EUA" right={<span className="text-neutral-500">FRED{r && `, ${day(r.curveDate)}`}</span>}>
          <Legend items={CURVES.map(([, label, color]) => ({ label, color, dash: label !== "Atual" }))} />
          <div className="h-[280px] p-2">
            {!r ? <Message>Carregando...</Message> : (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={r.curve} margin={{ right: 40 }}>
                  <CartesianGrid vertical={false} stroke="#1f1f1f" />
                  <XAxis dataKey="label" {...axis} />
                  <YAxis {...axis} width={56} domain={["auto", "auto"]} tickFormatter={percent} />
                  <Tooltip {...chartTooltip} formatter={(v: number, n: string) => [percent(v), n]} />
                  {CURVES.map(([key, label, color]) => <Line key={key} dataKey={key} name={label} stroke={color} strokeWidth={key === "now" ? 2.5 : 1.5} strokeDasharray={key === "now" ? undefined : "5 4"} dot={false} isAnimationActive={false} />)}
                </LineChart>
              </ResponsiveContainer>
            )}
          </div>
        </Panel>
        <Panel title="Selic e inflação no Brasil" right={<span className="text-neutral-500">Banco Central, 5 anos</span>}>
          <Legend items={[{ label: "Selic meta", color: "#f59e0b" }, { label: "IPCA 12 meses", color: "#38bdf8" }]} />
          <div className="h-[280px] p-2">
            {!brazil ? <Message>Carregando...</Message> : (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={brazil} margin={{ right: 40 }}>
                  <CartesianGrid vertical={false} stroke="#1f1f1f" />
                  <XAxis dataKey="month" {...axis} minTickGap={48} tickFormatter={month} />
                  <YAxis {...axis} width={56} tickFormatter={percent} />
                  <Tooltip {...chartTooltip} labelFormatter={month} formatter={(v: number, n: string) => [percent(v), n]} />
                  <Line type="stepAfter" dataKey="selic" name="Selic meta" stroke="#f59e0b" strokeWidth={2} dot={false} isAnimationActive={false} />
                  <Line dataKey="ipca" name="IPCA 12 meses" stroke="#38bdf8" strokeWidth={2} dot={false} isAnimationActive={false} />
                </LineChart>
              </ResponsiveContainer>
            )}
          </div>
        </Panel>
        <Crosses quotes={quotes} />
        <Panel title="Commodities e cripto">
          <table className="w-full text-right text-xs tabular-nums">
            <tbody>
              {quotes.filter(q => q.group === "Commodities" || q.group === "Cripto").map(q => (
                <tr key={q.symbol} onClick={() => onSelect(q.symbol)} className="cursor-pointer border-b border-neutral-900 hover:bg-neutral-900">
                  <td className="px-3 py-1 text-left"><button>{q.name}</button></td>
                  <td className="px-2">{price(q.price)} <span className="text-neutral-500">{q.currency === "USX" ? "US¢" : q.currency}</span></td>
                  <td className={`px-2 ${tone(q.changePct)}`}>{signed(q.changePct, percent)}</td>
                  <td className="w-28 px-3"><RangeBar low={q.low52} high={q.high52} value={q.price} label="52 semanas" /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      </div>
    </div>
  );
}

/** Quanto 1 unidade da linha vale na moeda da coluna, a partir dos pares contra o dólar. */
function Crosses({ quotes }: { quotes: Quote[] }) {
  const p = (s: string) => quotes.find(q => q.symbol === s)?.price;
  const inverse = (v?: number) => (v ? 1 / v : undefined);
  const usd: Array<[string, number | undefined]> = [["USD", 1], ["BRL", inverse(p("USDBRL=X"))], ["EUR", p("EURUSD=X")], ["GBP", p("GBPUSD=X")], ["JPY", inverse(p("USDJPY=X"))]];
  return (
    <Panel title="Moedas cruzadas" right={<span className="text-neutral-500">1 unidade da linha em moeda da coluna</span>}>
      <div className="overflow-x-auto">
        <table className="w-full text-right text-xs tabular-nums">
          <thead><tr><th />{usd.map(([c]) => <th key={c} className="px-3 py-2 text-amber-500">{c}</th>)}</tr></thead>
          <tbody>
            {usd.map(([row, a]) => (
              <tr key={row} className="border-t border-neutral-900">
                <th className="px-3 py-2 text-left text-amber-500">{row}</th>
                {usd.map(([col, b]) => <td key={col} className={`px-3 ${row === col ? "text-neutral-700" : ""}`}>{row === col ? "1" : a && b ? num(a / b, 4) : "—"}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}
