import { useMemo, useState } from "react";
import { Area, AreaChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { Quote } from "../../../../server/marketData";
import { trpc } from "@/lib/trpc";
import { LOCALE, Message, Panel, price, signed, num, stamp, Tabs, tone } from "./ui";

const RANGES = [["1d", "1D"], ["5d", "5D"], ["1mo", "1M"], ["6mo", "6M"], ["1y", "1A"], ["5y", "5A"]] as const;
type Range = (typeof RANGES)[number][0];

export function PriceChart({ symbol, quote }: { symbol: string; quote?: Quote }) {
  const [range, setRange] = useState<Range>("1d");
  const intraday = range === "1d" || range === "5d";
  const history = trpc.terminal.history.useQuery({ symbol, range }, { refetchInterval: range === "1d" ? 60_000 : false, retry: 1 });
  const points = history.data ?? [];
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
      <div className="h-[330px] p-2">
        {history.isLoading ? <Message>Carregando histórico...</Message>
        : history.error ? <Message error>{history.error.message}</Message>
        : !points.length ? <Message>Sem negócios neste período. Escolha um período maior.</Message>
        : (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={points} margin={{ right: 24 }}>
              <CartesianGrid vertical={false} stroke="#1f1f1f" />
              <XAxis dataKey="t" stroke="#404040" tick={{ fontSize: 11, fill: "#a3a3a3" }} minTickGap={56} tickFormatter={fmt} />
              <YAxis stroke="#404040" tick={{ fontSize: 11, fill: "#a3a3a3" }} domain={["auto", "auto"]} width={72} tickFormatter={(v: number) => price(v)} />
              <Tooltip
                contentStyle={{ background: "#0a0a0a", border: "1px solid #404040", fontSize: 12 }}
                labelStyle={{ color: "#a3a3a3" }}
                itemStyle={{ color: "#e5e5e5" }}
                labelFormatter={fmt}
                formatter={(v: number) => [price(v), "Preço"]}
              />
              {range === "1d" && quote?.prevClose != null && <ReferenceLine y={quote.prevClose} stroke="#f59e0b" strokeDasharray="4 4" ifOverflow="extendDomain" />}
              <Area type="linear" dataKey="p" stroke={color} strokeWidth={2} fill={color} fillOpacity={0.1} isAnimationActive={false} />
            </AreaChart>
          </ResponsiveContainer>
        )}
      </div>
    </Panel>
  );
}
