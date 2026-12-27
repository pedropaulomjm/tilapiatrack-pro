import { useMemo, useState } from "react";
import { Area, Bar, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { Quote } from "../../../../server/marketData";
import { trpc } from "@/lib/trpc";
import { axis, chartTooltip, compact, Legend, LOCALE, Message, Panel, price, signed, num, stamp, Tabs, tone } from "./ui";

const RANGES = [["1d", "1D"], ["5d", "5D"], ["1mo", "1M"], ["6mo", "6M"], ["1y", "1A"], ["5y", "5A"]] as const;
type Range = (typeof RANGES)[number][0];

export function PriceChart({ symbol, quote }: { symbol: string; quote?: Quote }) {
  const [range, setRange] = useState<Range>("1d");
  const intraday = range === "1d" || range === "5d";
  const history = trpc.terminal.history.useQuery({ symbol, range }, { refetchInterval: range === "1d" ? 60_000 : false, retry: 1 });
  const daily = range === "6mo" || range === "1y";
  const points = useMemo(() => {
    const list = history.data ?? [];
    const average = (n: number, i: number) => (daily && i >= n - 1 ? list.slice(i - n + 1, i + 1).reduce((s, x) => s + x.p, 0) / n : null);
    return list.map((x, i) => ({ ...x, mm20: average(20, i), mm50: average(50, i) }));
  }, [history.data, daily]);
  const maxVolume = Math.max(0, ...points.map(x => x.v ?? 0));
  const base = range === "1d" ? quote?.prevClose ?? points[0]?.p : points[0]?.p;
  const last = points.at(-1)?.p;
  const color = base !== undefined && last !== undefined && last < base ? "#f87171" : "#34d399";
  const fmt = useMemo(
    () => (t: number) =>
      new Date(t).toLocaleString(
        LOCALE,
        range === "1d" ? { hour: "2-digit", minute: "2-digit" }
        : intraday ? { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }
        : { day: "2-digit", month: "2-digit", year: "2-digit" }
      ),
    [range, intraday]
  );

  return (
    <Panel
      title={quote ? `${quote.symbol} · ${quote.name}` : symbol}
      right={<Tabs items={RANGES} value={range} onChange={setRange} />}
    >
      {quote && (
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 px-3 pt-2 text-xs tabular-nums">
          <span className="text-2xl font-bold text-neutral-100">{price(quote.price)} <span className="text-xs text-neutral-500">{quote.currency}</span></span>
          <span className={tone(quote.change)}>{signed(quote.change, price)} ({signed(quote.changePct, n => `${num(n)}%`)})</span>
          {quote.low !== null && quote.high !== null && <span className="text-neutral-500">Dia {price(quote.low)} a {price(quote.high)}</span>}
          {quote.high52 !== null && (
            <span className="text-neutral-500">{quote.low52 !== null ? `52 semanas ${price(quote.low52)} a ${price(quote.high52)}` : `Máxima de 52 semanas ${price(quote.high52)}`}</span>
          )}
          <span className={quote.marketOpen ? "text-emerald-400" : "text-neutral-500"}>
            {quote.marketOpen ? "Em negociação" : "Mercado fechado"}, último negócio {stamp(quote.asOf)}
          </span>
        </div>
      )}
      {daily && points.length > 50 && <Legend items={[{ label: "Preço", color }, { label: "Média 20 dias", color: "#f59e0b" }, { label: "Média 50 dias", color: "#38bdf8" }]} />}
      <div className="h-[330px] p-2">
        {history.isLoading ? <Message>Carregando histórico...</Message>
        : history.error ? <Message error>{history.error.message}</Message>
        : !points.length ? <Message>Sem negócios neste período. Escolha um período maior.</Message>
        : (
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={points} margin={{ right: 40 }}>
              <CartesianGrid vertical={false} stroke="#1f1f1f" />
              <XAxis dataKey="t" {...axis} minTickGap={56} tickFormatter={fmt} />
              <YAxis {...axis} domain={["auto", "auto"]} width={72} tickFormatter={(v: number) => price(v)} />
              <Tooltip
                {...chartTooltip}
                labelFormatter={fmt}
                formatter={(v: number, name: string) => [name === "Volume" ? compact(v) : price(v), name]}
              />
              {maxVolume > 0 && <YAxis yAxisId="v" hide domain={[0, maxVolume * 5]} />}
              {maxVolume > 0 && <Bar yAxisId="v" dataKey="v" name="Volume" fill="#525252" isAnimationActive={false} />}
              {range === "1d" && quote?.prevClose != null && <ReferenceLine y={quote.prevClose} stroke="#f59e0b" strokeDasharray="4 4" ifOverflow="extendDomain" />}
              <Area type="linear" dataKey="p" name="Preço" stroke={color} strokeWidth={2} fill={color} fillOpacity={0.1} isAnimationActive={false} />
              {daily && <Line dataKey="mm20" name="Média 20 dias" stroke="#f59e0b" strokeWidth={1.5} dot={false} isAnimationActive={false} />}
              {daily && <Line dataKey="mm50" name="Média 50 dias" stroke="#38bdf8" strokeWidth={1.5} dot={false} isAnimationActive={false} />}
            </ComposedChart>
          </ResponsiveContainer>
        )}
      </div>
    </Panel>
  );
}
