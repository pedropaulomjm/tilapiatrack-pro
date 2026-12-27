import type { Filing } from "../../../../server/market/cvm";
import { day, Message } from "./ui";

export function Filings({ items, loading, error, onSelect, maxHeight = "max-h-[420px]" }: {
  items?: Filing[];
  loading: boolean;
  error?: string;
  onSelect?: (symbol: string) => void;
  maxHeight?: string;
}) {
  if (loading) return <Message>Consultando CVM e SEC...</Message>;
  if (error) return <Message error>{error}</Message>;
  if (!items?.length) return <Message>Nenhum arquivamento encontrado.</Message>;
  return (
    <ul className={`${maxHeight} overflow-y-auto`}>
      {items.map(f => (
        <li key={`${f.source}${f.id}${f.ticker}`} className="border-b border-neutral-900 px-3 py-2 text-xs">
          <div className="flex flex-wrap gap-x-2 text-[11px] text-neutral-500">
            <span className="tabular-nums">{day(f.date)}</span>
            <span className="text-amber-600">{f.source}</span>
            <span>{f.category}</span>
            {f.ticker && (
              <button className="text-neutral-300 hover:text-amber-400" onClick={() => onSelect?.(f.ticker!)}>
                {f.ticker}
              </button>
            )}
            {f.isDeal && <span className="text-emerald-400">M&amp;A</span>}
          </div>
          <a href={f.url} target="_blank" rel="noreferrer" className="mt-0.5 block text-neutral-200 hover:text-amber-400">
            <span className="text-neutral-400">{f.company}:</span> {f.subject}
          </a>
        </li>
      ))}
    </ul>
  );
}
