import { trpc } from "@/lib/trpc";
import { Filings } from "./Filings";
import { PriceChart } from "./PriceChart";
import { compact, day, Message, Notes, num, Panel, pct, Stat, times } from "./ui";

export function CompanyPanel({ symbol, onSelect }: { symbol: string; onSelect: (s: string) => void }) {
  const company = trpc.terminal.company.useQuery(symbol, { retry: false, staleTime: 60_000 });
  const filings = trpc.terminal.companyFilings.useQuery(symbol, { retry: false, staleTime: 30 * 60_000 });
  if (company.isLoading) return <Message>Lendo demonstrações de {symbol}. A primeira consulta do dia leva alguns segundos.</Message>;
  if (company.error) return <Message error>{company.error.message}</Message>;
  const { quote, statements: s, multiples: m, unavailable } = company.data!;
  const periods = s ? [...s.annual.map(p => ({ ...p, label: p.end.endsWith("-12-31") ? p.end.slice(0, 4) : p.end.slice(0, 7).split("-").reverse().join("/") })), ...(s.ltm && s.ltm.end !== s.annual.at(-1)?.end ? [{ ...s.ltm, label: `12M ${s.ltm.end.slice(0, 7).split("-").reverse().join("/")}` }] : [])] : [];
  const lines = [
    ["Receita", "revenue"], ["EBITDA", "ebitda"], ["EBIT", "ebit"], ["Lucro líquido", "netIncome"], ["Caixa operacional", "cfo"], ["Capex", "capex"],
  ] as const;

  return (
    <div className="grid grid-cols-1 gap-2 xl:grid-cols-12">
      <div className="space-y-2 xl:col-span-7">
        <PriceChart symbol={quote.symbol} quote={quote} />
        {s && m ? (
          <Panel title="Valor e múltiplos" right={<span className="text-neutral-500">Últimos 12 meses, {s.currency}</span>}>
            <div className="grid grid-cols-2 gap-1 p-2 sm:grid-cols-4">
              <Stat label="Valor de mercado" value={compact(m.marketCap)} />
              <Stat label="Valor da firma (EV)" value={compact(m.enterpriseValue)} />
              <Stat label="Dívida líquida" value={compact(m.netDebt)} />
              <Stat label="Caixa livre" value={compact(m.fcf)} />
              <Stat label="P/L" value={times(m.pe)} />
              <Stat label="EV/EBITDA" value={times(m.evEbitda)} />
              <Stat label="EV/Receita" value={times(m.evRevenue)} />
              <Stat label="P/VP" value={times(m.pb)} />
              <Stat label="Margem EBITDA" value={pct(m.ebitdaMargin)} />
              <Stat label="ROE" value={pct(m.roe)} />
              <Stat label="Dív. líq./EBITDA" value={m.netDebtEbitda !== null ? times(m.netDebtEbitda) : "—"} />
              <Stat label="Caixa livre / valor" value={pct(m.fcfYield)} />
            </div>
            <Notes items={s.notes} />
          </Panel>
        ) : <Panel title="Demonstrações"><Message>{unavailable}</Message></Panel>}
      </div>
      <div className="space-y-2 xl:col-span-5">
        {s && (
          <Panel
            title={s.company}
            right={<a className="text-neutral-400 hover:text-amber-400" href={s.sourceUrl} target="_blank" rel="noreferrer">{s.source}</a>}
          >
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs tabular-nums">
                <thead className="text-neutral-500">
                  <tr><th className="px-3 py-1.5 text-left font-normal">{s.currency} milhões</th>{periods.map(p => <th key={p.label} className="whitespace-nowrap px-2 font-normal">{p.label}</th>)}</tr>
                </thead>
                <tbody>
                  {lines.map(([label, key]) => (
                    <tr key={key} className="border-t border-neutral-900">
                      <th className="whitespace-nowrap px-3 py-1.5 text-left font-normal text-neutral-400">{label}</th>
                      {periods.map(p => <td key={p.label} className={`px-2 ${(p[key] ?? 0) < 0 ? "text-red-400" : ""}`}>{p[key] === null ? "—" : num(p[key]! / 1e6, 0)}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {s.balance && (
              <div className="grid grid-cols-2 gap-1 border-t border-neutral-800 p-2 sm:grid-cols-4">
                <Stat label={`Ativo total, ${day(s.balance.end)}`} value={compact(s.balance.totalAssets)} />
                <Stat label="Caixa e aplicações" value={compact(s.balance.cash)} />
                <Stat label="Dívida bruta" value={compact(s.balance.debt)} />
                <Stat label="Patrimônio líquido" value={compact(s.balance.equity)} />
              </div>
            )}
          </Panel>
        )}
        <Panel title="Arquivamentos da empresa">
          <Filings items={filings.data} loading={filings.isLoading} error={filings.error?.message} onSelect={onSelect} />
        </Panel>
      </div>
    </div>
  );
}
