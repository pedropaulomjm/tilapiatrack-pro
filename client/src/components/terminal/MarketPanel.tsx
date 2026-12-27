import { useMemo, useState } from "react";
import type { MarketSnapshot, Quote } from "../../../../server/marketData";
import { trpc } from "@/lib/trpc";
import { Filings } from "./Filings";
import { PriceChart } from "./PriceChart";
import { compact, day, inputClass, Message, num, Panel, price, signed, stamp, tone } from "./ui";

export function MarketPanel({ quotes, sources, symbol, onSelect, onOpenCompany, flashes }: {
  quotes: Quote[];
  sources: MarketSnapshot["sources"];
  symbol: string;
  onSelect: (s: string) => void;
  onOpenCompany: (s: string) => void;
  flashes: Record<string, "up" | "down">;
}) {
  const [filter, setFilter] = useState("");
  const macro = trpc.terminal.macro.useQuery(undefined, { staleTime: 10 * 60_000, retry: 1 });
  const filings = trpc.terminal.filings.useQuery({ dealsOnly: false }, { staleTime: 30 * 60_000, retry: 1 });
  const known = quotes.find(q => q.symbol === symbol);
  const extra = trpc.terminal.quote.useQuery(symbol, { enabled: !known, refetchInterval: 30_000, retry: false });

  const groups = useMemo(() => {
    const f = filter.trim().toLowerCase();
    const out = new Map<string, Quote[]>();
    quotes
      .filter(q => !f || `${q.symbol} ${q.name} ${q.group}`.toLowerCase().includes(f))
      .forEach(q => out.set(q.group, [...(out.get(q.group) ?? []), q]));
    return Array.from(out);
  }, [quotes, filter]);
  const down = sources.filter(s => !s.ok);

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-1 sm:grid-cols-5 xl:grid-cols-10">
        {macro.data?.map(m => (
          <div key={m.id} className="border border-neutral-800 bg-neutral-950 px-2 py-1.5" title={`${m.source}, ${day(m.date)}`}>
            <div className="text-[11px] leading-tight text-neutral-400">{m.label}</div>
            <div className="text-sm font-bold tabular-nums">{m.unit === "R$" ? `R$ ${num(m.value, 4)}` : `${num(m.value)}%`}</div>
            <div className="text-[10px] text-neutral-500">{m.label.startsWith("IPCA") ? m.date.slice(0, 7).split("-").reverse().join("/") : day(m.date)}</div>
          </div>
        ))}
        {macro.error && <div className="col-span-full"><Message error>{macro.error.message}</Message></div>}
      </div>
      {down.map(s => (
        <div key={s.name} role="alert" className="border border-red-800 bg-red-950/40 px-3 py-2 text-xs text-red-300">
          {s.name} fora do ar ({s.error}). {s.lastSuccess ? `Os dados na tela são de ${stamp(s.lastSuccess)}.` : "Sem dados desta fonte."}
        </div>
      ))}
      <div className="grid grid-cols-1 gap-2 xl:grid-cols-12">
        <Panel
          title={`Mercados (${quotes.length})`}
          className="xl:col-span-5"
          right={<div className="w-44"><input aria-label="Filtrar ativos" placeholder="Filtrar" value={filter} onChange={e => setFilter(e.target.value)} className={inputClass} /></div>}
        >
          <div className="max-h-[820px] overflow-auto">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-neutral-950 text-neutral-500">
                <tr className="text-right">
                  <th className="px-3 py-1.5 text-left font-normal">Ativo</th>
                  <th className="px-2 font-normal">Último</th>
                  <th className="px-2 font-normal">Dia</th>
                  <th className="hidden px-2 font-normal md:table-cell">Volume</th>
                  <th className="px-2 font-normal">Negócio</th>
                </tr>
              </thead>
              {groups.map(([group, rows]) => (
                <tbody key={group}>
                  <tr><th colSpan={5} className="border-y border-neutral-800 bg-neutral-900 px-3 py-1 text-left text-amber-500">{group}</th></tr>
                  {rows.map(q => (
                    <tr
                      key={q.symbol}
                      onClick={() => onSelect(q.symbol)}
                      onDoubleClick={() => onOpenCompany(q.symbol)}
                      className={`cursor-pointer border-b border-neutral-900 text-right tabular-nums hover:bg-neutral-900 ${q.symbol === symbol ? "bg-amber-950/40" : ""}`}
                    >
                      <td className="max-w-0 px-3 py-1.5 text-left" style={{ width: "42%" }}>
                        <button className="block w-full truncate text-left font-bold text-neutral-100">{q.symbol}</button>
                        <span className="block truncate text-[11px] text-neutral-500">{q.name}</span>
                      </td>
                      <td className="px-2">
                        <span key={`${q.price}${q.asOf}`} className={flashes[q.symbol] ? `flash-${flashes[q.symbol]}` : ""}>{price(q.price)}</span>
                        <span className="block text-[10px] text-neutral-600">{q.currency}</span>
                      </td>
                      <td className={`px-2 ${tone(q.changePct)}`}>{signed(q.changePct, n => `${num(n)}%`)}</td>
                      <td className="hidden whitespace-nowrap px-2 text-neutral-500 md:table-cell">{compact(q.volume)}</td>
                      <td className={`px-2 ${q.marketOpen ? "text-emerald-400" : "text-neutral-500"}`} title={q.marketOpen ? "Em negociação" : "Mercado fechado"}>{stamp(q.asOf)}</td>
                    </tr>
                  ))}
                </tbody>
              ))}
            </table>
            {!quotes.length && <Message>Carregando cotações...</Message>}
            {!!quotes.length && !groups.length && <Message>Nenhum ativo com esse nome. Use a busca no topo para qualquer outro ticker.</Message>}
          </div>
        </Panel>
        <div className="space-y-2 xl:col-span-7">
          <PriceChart symbol={symbol} quote={known ?? extra.data} />
          {extra.error && <Message error>{extra.error.message}</Message>}
          <Panel title="Fatos relevantes e arquivamentos">
            <Filings items={filings.data} loading={filings.isLoading} error={filings.error?.message} onSelect={onOpenCompany} maxHeight="max-h-[380px]" />
          </Panel>
        </div>
      </div>
    </div>
  );
}
