import { trpc } from "@/lib/trpc";
import { Filings } from "./Filings";
import { PriceChart } from "./PriceChart";
import { compact, day, Message, Notes, num, Panel, pct, signed, stamp, Stat, times, tone } from "./ui";

export function CompanyPanel({ symbol, onSelect }: { symbol: string; onSelect: (s: string) => void }) {
  const company = trpc.terminal.company.useQuery(symbol, { retry: false, staleTime: 60_000 });
  const filings = trpc.terminal.companyFilings.useQuery(symbol, { retry: false, staleTime: 30 * 60_000 });
  const stats = trpc.terminal.stats.useQuery(symbol, { retry: false, staleTime: 30 * 60_000 });
  // O Yahoo zera o volume do dia em papéis da B3; o histórico diário traz o valor
  const year = trpc.terminal.history.useQuery({ symbol, range: "1y" }, { retry: false, staleTime: 15 * 60_000 });
  const news = trpc.terminal.news.useQuery(symbol, { retry: false, staleTime: 10 * 60_000 });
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
        {stats.data && (
          <Panel title="Desempenho e risco" right={<span className="text-neutral-500">Com proventos, 1 ano, {quote.currency}</span>}>
            <div className="grid grid-cols-2 gap-1 p-2 sm:grid-cols-4">
              {([["1 mês", stats.data.month], ["3 meses", stats.data.quarter], ["No ano", stats.data.ytd], ["12 meses", stats.data.year]] as const).map(([l, v]) => (
                <Stat key={l} label={l} value={signed(v, n => pct(n))} className={tone(v)} />
              ))}
              <Stat label="Volatilidade anual" value={pct(stats.data.vol)} />
              <Stat label="Abaixo da máxima" value={pct(stats.data.drawdown)} />
              <Stat label="Posição na faixa do ano" value={pct(stats.data.position, 0)} />
              <Stat label="Volume, última sessão" value={compact(quote.volume ?? year.data?.at(-1)?.v)} />
            </div>
          </Panel>
        )}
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
        <Panel title="Notícias" right={<span className="text-neutral-500">Yahoo Finance</span>}>
          {news.isLoading ? <Message>Buscando notícias...</Message>
          : news.error ? <Message error>{news.error.message}</Message>
          : !news.data?.length ? <Message>Nenhuma notícia recente. Veja os arquivamentos oficiais abaixo.</Message>
          : (
            <ul className="max-h-[300px] overflow-y-auto">
              {news.data.map(n => (
                <li key={n.id} className="border-b border-neutral-900 px-3 py-1.5 text-xs">
                  <a href={n.url} target="_blank" rel="noreferrer" className="hover:text-amber-400">
                    <span className="mr-2 tabular-nums text-neutral-500">{stamp(n.at)}</span>{n.title} <span className="text-[11px] text-neutral-500">{n.publisher}</span>
                  </a>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title="Arquivamentos da empresa">
          <Filings items={filings.data} loading={filings.isLoading} error={filings.error?.message} onSelect={onSelect} />
        </Panel>
      </div>
    </div>
  );
}
