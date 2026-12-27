import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { toast } from "sonner";
import { alignSeries } from "@shared/finance";
import { trpc } from "@/lib/trpc";
import { axis, buttonClass, chartTooltip, day, inputClass, Message, num, Panel, pct, RangeBar, signed, Tabs, tone } from "./ui";

const RANGES = [["1mo", "1M"], ["6mo", "6M"], ["1y", "1A"], ["5y", "5A"]] as const;
const COLORS = ["#f59e0b", "#38bdf8", "#f472b6", "#a3e635", "#c4b5fd"];

export function ComparePanel({ symbols, onChange, onSelect }: { symbols: string[]; onChange: (s: string[]) => void; onSelect: (s: string) => void }) {
  const [range, setRange] = useState<(typeof RANGES)[number][0]>("1y");
  const [text, setText] = useState("");
  const histories = trpc.useQueries(t => symbols.map(symbol => t.terminal.history({ symbol, range }, { staleTime: 15 * 60_000, retry: 1 })));
  const stats = trpc.useQueries(t => symbols.map(s => t.terminal.stats(s, { staleTime: 30 * 60_000, retry: 1 })));
  // Cores seguem o ativo, não a posição de quem carregou primeiro
  const loaded = symbols.flatMap((symbol, i) => (histories[i].data?.length ? [{ symbol, color: COLORS[i], points: histories[i].data! }] : []));
  const { dates, values } = alignSeries(loaded.map(l => l.points.map(p => ({ date: new Date(p.t).toISOString().slice(0, 10), value: p.p }))));
  const data = dates.map((date, i) => ({ date, ...Object.fromEntries(loaded.map((_, k) => [`s${k}`, values[k][i] / values[k][0] - 1])) }));
  const failed = symbols.filter((_, i) => histories[i].error);
  useEffect(() => {
    if (failed.length) toast.error(`Sem histórico para ${failed.join(", ")}`);
  }, [failed.join()]);

  const submit = () => {
    const s = text.trim().toUpperCase();
    if (!s) return;
    const symbol = /^[A-Z][A-Z0-9]{3}\d{1,2}$/.test(s) ? `${s}.SA` : s;
    if (symbols.length >= COLORS.length) return void toast.error("Compare até 5 ativos por vez.");
    if (!symbols.includes(symbol)) onChange([...symbols, symbol]);
    setText("");
  };

  return (
    <div className="space-y-2">
      <Panel title="Desempenho comparado" right={<Tabs items={RANGES} value={range} onChange={setRange} />}>
        <form className="flex flex-wrap items-center gap-2 px-3 pt-2" onSubmit={e => { e.preventDefault(); submit(); }}>
          {symbols.map((s, i) => (
            <span key={s} className="flex items-center gap-1.5 border border-neutral-700 px-2 py-1 text-xs">
              <span className="h-2 w-2" style={{ background: COLORS[i] }} />{s}
              <button type="button" aria-label={`Remover ${s}`} onClick={() => onChange(symbols.filter(x => x !== s))} className="text-neutral-500 hover:text-red-400"><X className="h-3 w-3" /></button>
            </span>
          ))}
          <div className="w-32"><input aria-label="Adicionar ticker à comparação" placeholder="Ticker" className={inputClass} value={text} onChange={e => setText(e.target.value)} /></div>
          <button className={buttonClass}>Adicionar</button>
        </form>
        <div className="h-[420px] p-2">
          {!symbols.length ? <Message>Adicione um ticker para começar.</Message> : !data.length ? <Message>Carregando históricos...</Message> : (
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={data} margin={{ right: 40 }}>
                <CartesianGrid vertical={false} stroke="#1f1f1f" />
                <XAxis dataKey="date" {...axis} minTickGap={56} tickFormatter={day} />
                <YAxis {...axis} width={56} tickFormatter={(v: number) => pct(v, 0)} />
                <ReferenceLine y={0} stroke="#525252" />
                <Tooltip {...chartTooltip} labelFormatter={day} formatter={(v: number, n: string) => [pct(v), n]} />
                {loaded.map((l, i) => <Line key={l.symbol} dataKey={`s${i}`} name={l.symbol} stroke={l.color} strokeWidth={2} dot={false} isAnimationActive={false} />)}
              </LineChart>
            </ResponsiveContainer>
          )}
        </div>
        <p className="px-3 pb-2 text-[11px] text-neutral-500">Gráfico: variação do preço, sem proventos, cada ativo na sua moeda. Tabela: 1 ano com proventos.</p>
      </Panel>
      <Panel title="Retorno e risco">
        <div className="overflow-x-auto">
          <table className="w-full text-right text-xs tabular-nums">
            <thead className="text-neutral-500"><tr><th className="px-3 py-1.5 text-left font-normal">Ativo</th>{["1 mês", "3 meses", "No ano", "12 meses", "Volatilidade", "Abaixo da máxima", "Faixa do ano"].map(h => <th key={h} className="px-3 font-normal">{h}</th>)}</tr></thead>
            <tbody>
              {symbols.map((s, i) => {
                const d = stats[i].data;
                return (
                  <tr key={s} className="border-t border-neutral-900">
                    <td className="px-3 py-1.5 text-left"><button className="font-bold hover:text-amber-400" onClick={() => onSelect(s)}>{s}</button></td>
                    {[d?.month, d?.quarter, d?.ytd, d?.year].map((v, k) => <td key={k} className={`px-3 ${tone(v)}`}>{signed(v, n => pct(n))}</td>)}
                    <td className="px-3">{pct(d?.vol)}</td>
                    <td className="px-3">{pct(d?.drawdown)}</td>
                    <td className="w-28 px-3">{d?.position != null ? <RangeBar low={0} high={1} value={d.position} label={`${num(d.position * 100, 0)}%`} /> : "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}
