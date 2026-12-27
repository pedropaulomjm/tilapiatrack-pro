import type { Quote } from "../../../../server/marketData";
import { num, Panel, signed } from "./ui";

/** Satura em ±3% para um único papel extremo não apagar os demais. */
function background(change: number | null): string {
  if (change === null) return "#171717";
  const x = Math.min(1, Math.abs(change) / 3);
  return change >= 0 ? `rgba(5, 150, 105, ${0.15 + x * 0.75})` : `rgba(220, 38, 38, ${0.15 + x * 0.75})`;
}

export function HeatmapPanel({ quotes, onSelect }: { quotes: Quote[]; onSelect: (s: string) => void }) {
  const groups = Array.from(new Set(quotes.map(q => q.group))).map(g => {
    const rows = quotes.filter(q => q.group === g).sort((a, b) => (b.changePct ?? -99) - (a.changePct ?? -99));
    return { g, rows, up: rows.filter(q => (q.changePct ?? 0) > 0).length };
  });
  return (
    <div className="grid grid-cols-1 gap-2 xl:grid-cols-2">
      {groups.map(({ g, rows, up }) => (
        <Panel key={g} title={g} right={<span className="text-neutral-400">{up} de {rows.length} em alta</span>}>
          <div className="grid grid-cols-3 gap-px p-px sm:grid-cols-5">
            {rows.map(q => (
              <button key={q.symbol} onClick={() => onSelect(q.symbol)} title={q.name} style={{ background: background(q.changePct) }} className="h-16 min-w-0 px-2 text-left text-white hover:outline hover:outline-1 hover:outline-amber-400">
                <span className="block truncate text-xs font-bold">{q.symbol.replace(/\.SA$/, "")}</span>
                <span className="block truncate text-[10px] text-white/75">{q.name}</span>
                <span className="block text-xs tabular-nums">{signed(q.changePct, n => `${num(n)}%`)}</span>
              </button>
            ))}
          </div>
        </Panel>
      ))}
    </div>
  );
}
