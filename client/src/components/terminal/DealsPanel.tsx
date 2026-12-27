import { useState, type FormEvent } from "react";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { dcf, dcfSensitivity, median, mergerModel } from "@shared/finance";
import { trpc } from "@/lib/trpc";
import { Filings } from "./Filings";
import { buttonClass, compact, day, Field, inputClass, Message, Notes, num, NumberField, Panel, pct, price, signed, Stat, Tabs, times, tone, usePrivacy } from "./ui";

const STAGES = { prospeccao: "Prospecção", mandato: "Mandato", marketing: "Marketing", loi: "LOI", diligencia: "Diligência", spa: "SPA", fechado: "Fechado", perdido: "Perdido" } as const;
type Stage = keyof typeof STAGES;
const VIEWS = [["radar", "Radar"], ["pipeline", "Pipeline"], ["comps", "Comparáveis"], ["dcf", "DCF"], ["fusao", "Fusão"]] as const;

export function DealsPanel({ symbol, onSelect }: { symbol: string; onSelect: (s: string) => void }) {
  const [view, setView] = useState<(typeof VIEWS)[number][0]>("radar");
  return (
    <div className="space-y-2">
      <Tabs items={VIEWS} value={view} onChange={setView} />
      {view === "radar" && <Radar onSelect={onSelect} />}
      {view === "pipeline" && <Pipeline />}
      {view === "comps" && <Comps symbol={symbol} onSelect={onSelect} />}
      {view === "dcf" && <Dcf symbol={symbol} />}
      {view === "fusao" && <Merger />}
    </div>
  );
}

function Radar({ onSelect }: { onSelect: (s: string) => void }) {
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  const filings = trpc.terminal.filings.useQuery({ dealsOnly: true, query: query || undefined }, { staleTime: 30 * 60_000, retry: 1 });
  return (
    <Panel
      title="Operações divulgadas ao mercado"
      right={
        <form className="flex gap-1" onSubmit={e => { e.preventDefault(); setQuery(text); }}>
          <input aria-label="Buscar empresa ou assunto" placeholder="Empresa, ticker ou assunto" value={text} onChange={e => setText(e.target.value)} className={inputClass} />
          <button className={buttonClass}>Buscar</button>
        </form>
      }
    >
      <p className="border-b border-neutral-900 px-3 py-2 text-[11px] text-neutral-500">
        Todas as companhias abertas do Brasil (CVM) e principais emissores dos EUA (SEC). A seleção usa palavras-chave do assunto e pode deixar algo de fora.
      </p>
      <Filings items={filings.data} loading={filings.isLoading} error={filings.error?.message} onSelect={onSelect} maxHeight="max-h-[680px]" />
    </Panel>
  );
}

function Pipeline() {
  const { hide } = usePrivacy();
  const utils = trpc.useUtils();
  const deals = trpc.terminal.deals.list.useQuery(undefined, { retry: false });
  const refresh = () => void utils.terminal.deals.list.invalidate();
  const onError = (e: { message: string }) => { toast.error(e.message); refresh(); };
  const create = trpc.terminal.deals.create.useMutation({ onError, onSuccess: () => { setName(""); setTarget(""); setEv(null); refresh(); } });
  const update = trpc.terminal.deals.update.useMutation({ onError, onSuccess: refresh });
  const remove = trpc.terminal.deals.remove.useMutation({ onError, onSuccess: refresh });
  const [name, setName] = useState("");
  const [target, setTarget] = useState("");
  const [side, setSide] = useState<"venda" | "compra">("venda");
  const [currency, setCurrency] = useState("BRL");
  const [ev, setEv] = useState<number | null>(null);
  const [fee, setFee] = useState<number | null>(3);
  const [prob, setProb] = useState<number | null>(10);

  const open = deals.data?.filter(d => d.stage !== "fechado" && d.stage !== "perdido") ?? [];
  // Moedas diferentes não se somam
  const totals = Array.from(new Set(open.map(d => d.currency))).map(c => {
    const list = open.filter(d => d.currency === c);
    const feeOf = (d: (typeof list)[number]) => (Number(d.enterpriseValue ?? 0) * Number(d.feePct ?? 0)) / 100;
    return { c, ev: list.reduce((s, d) => s + Number(d.enterpriseValue ?? 0), 0), fee: list.reduce((s, d) => s + feeOf(d) * (d.probability / 100), 0) };
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    create.mutate({ name, target, side, currency, enterpriseValue: ev, feePct: fee, probability: Math.round(prob ?? 0) });
  };

  return (
    <Panel title="Pipeline de mandatos">
      {deals.error && <Message error>{deals.error.message}</Message>}
      {!!totals.length && (
        <div className="grid grid-cols-2 gap-1 p-2 sm:grid-cols-4">
          {totals.flatMap(t => [
            <Stat key={`${t.c}ev`} label={`EV em aberto, ${t.c}`} value={compact(t.ev)} />,
            <Stat key={`${t.c}fee`} label={`Honorários ponderados, ${t.c}`} value={compact(t.fee)} />,
          ])}
        </div>
      )}
      {deals.data && !deals.data.length && <Message>Nenhuma operação cadastrada. Adicione a primeira abaixo.</Message>}
      {!!deals.data?.length && (
        <div className="overflow-x-auto">
          <table className="w-full text-xs tabular-nums">
            <thead className="text-left text-neutral-500"><tr>{["Operação", "Alvo", "Lado", "EV", "Honorário", "Etapa", "Chance", ""].map(h => <th key={h} className="px-3 py-1.5 font-normal">{h}</th>)}</tr></thead>
            <tbody>
              {deals.data.map((d, i) => (
                <tr key={d.id} className="border-t border-neutral-900">
                  <td className="px-3 py-1.5 font-bold">{hide(d.name, `Operação ${i + 1}`)}</td>
                  <td className="px-3">{hide(d.target, "Confidencial")}</td>
                  <td className="px-3">{d.side === "venda" ? "Venda" : "Compra"}</td>
                  <td className="whitespace-nowrap px-3">{d.enterpriseValue === null ? "—" : `${d.currency} ${compact(Number(d.enterpriseValue))}`}</td>
                  <td className="px-3">{d.feePct === null ? "—" : `${num(Number(d.feePct), 2)}%`}</td>
                  <td className="px-3">
                    <select aria-label={`Etapa de ${d.name}`} className={inputClass} value={d.stage} onChange={e => update.mutate({ id: d.id, stage: e.target.value as Stage, probability: e.target.value === "fechado" ? 100 : e.target.value === "perdido" ? 0 : d.probability })}>
                      {Object.entries(STAGES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                    </select>
                  </td>
                  <td className="px-3">
                    <select aria-label={`Chance de ${d.name}`} className={inputClass} value={d.probability} onChange={e => update.mutate({ id: d.id, stage: d.stage, probability: Number(e.target.value) })}>
                      {Array.from(new Set([0, 10, 25, 50, 75, 90, 100, d.probability])).sort((a, b) => a - b).map(p => <option key={p} value={p}>{p}%</option>)}
                    </select>
                  </td>
                  <td><button aria-label={`Excluir ${d.name}`} className="p-2 text-neutral-600 hover:text-red-400" onClick={() => window.confirm(`Excluir a operação ${d.name}?`) && remove.mutate(d.id)}><Trash2 className="h-3.5 w-3.5" /></button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <form onSubmit={submit} className="grid grid-cols-2 items-end gap-2 border-t border-neutral-800 p-3 sm:grid-cols-4 lg:grid-cols-8">
        <Field label="Operação"><input required className={inputClass} placeholder="Projeto Atlas" value={name} onChange={e => setName(e.target.value)} /></Field>
        <Field label="Empresa-alvo"><input required className={inputClass} value={target} onChange={e => setTarget(e.target.value)} /></Field>
        <Field label="Lado assessorado"><select className={inputClass} value={side} onChange={e => setSide(e.target.value as typeof side)}><option value="venda">Venda</option><option value="compra">Compra</option></select></Field>
        <Field label="Moeda"><input required maxLength={3} className={inputClass} value={currency} onChange={e => setCurrency(e.target.value.toUpperCase())} /></Field>
        <NumberField label="Valor da firma" value={ev} onChange={setEv} />
        <NumberField label="Honorário %" value={fee} onChange={setFee} />
        <NumberField label="Chance %" value={prob} onChange={setProb} />
        <button className={buttonClass} disabled={create.isPending}>Adicionar</button>
      </form>
    </Panel>
  );
}

function Comps({ symbol, onSelect }: { symbol: string; onSelect: (s: string) => void }) {
  const [text, setText] = useState("SLCE3, AGRO3, SMTO3, BEEF3, MBRF3");
  const [list, setList] = useState<string[]>([]);
  const [ebitda, setEbitda] = useState<number | null>(null);
  const [netDebt, setNetDebt] = useState<number | null>(null);
  const comps = trpc.terminal.compare.useQuery(list, { enabled: list.length > 0, staleTime: 60_000 });
  const ok = comps.data?.flatMap(r => (r.report?.multiples ? [r.report.multiples] : [])) ?? [];
  const med = { evEbitda: median(ok.map(m => m.evEbitda)), evRevenue: median(ok.map(m => m.evRevenue)), pe: median(ok.map(m => m.pe)), pb: median(ok.map(m => m.pb)), margin: median(ok.map(m => m.ebitdaMargin)), leverage: median(ok.map(m => m.netDebtEbitda)) };
  const implied = med.evEbitda !== null && ebitda !== null ? med.evEbitda * ebitda : null;
  return (
    <Panel title="Múltiplos de empresas comparáveis">
      <form className="flex gap-2 p-3" onSubmit={e => { e.preventDefault(); setList(Array.from(new Set(text.split(/[\s,;]+/).filter(Boolean))).slice(0, 12)); }}>
        <input aria-label="Tickers separados por vírgula" className={inputClass} value={text} onChange={e => setText(e.target.value)} placeholder={`${symbol}, ...`} />
        <button className={buttonClass}>Comparar</button>
      </form>
      {comps.isLoading && list.length > 0 && <Message>Lendo demonstrações...</Message>}
      {comps.error && <Message error>{comps.error.message}</Message>}
      {comps.data && (
        <>
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs tabular-nums">
              <thead className="text-neutral-500"><tr><th className="px-3 py-1.5 text-left font-normal">Empresa</th>{["Valor de mercado", "EV", "EV/EBITDA", "EV/Receita", "P/L", "P/VP", "Margem EBITDA", "Dív. líq./EBITDA", "Balanço"].map(h => <th key={h} className="px-2 font-normal">{h}</th>)}</tr></thead>
              <tbody>
                {comps.data.map(({ symbol: s, report, error }) => {
                  const m = report?.multiples;
                  const notes = report?.statements?.notes.filter(n => !n.startsWith("Capex")) ?? [];
                  return (
                    <tr key={s} className="border-t border-neutral-900">
                      <td className="px-3 py-1.5 text-left"><button className="font-bold hover:text-amber-400" onClick={() => onSelect(s)}>{s}</button><span className="block text-[11px] text-neutral-500">{error ?? report?.unavailable ?? (notes[0] || report?.quote.name)}</span></td>
                      <td className="px-2">{compact(m?.marketCap)}</td><td className="px-2">{compact(m?.enterpriseValue)}</td>
                      <td className="px-2">{times(m?.evEbitda)}</td><td className="px-2">{times(m?.evRevenue)}</td><td className="px-2">{times(m?.pe)}</td><td className="px-2">{times(m?.pb)}</td>
                      <td className="px-2">{pct(m?.ebitdaMargin)}</td><td className="px-2">{times(m?.netDebtEbitda)}</td>
                      <td className="px-2 text-neutral-500">{report?.statements?.balance ? day(report.statements.balance.end) : "—"}</td>
                    </tr>
                  );
                })}
                <tr className="border-t border-amber-700 font-bold text-amber-400"><td className="px-3 py-1.5 text-left">Mediana</td><td /><td /><td className="px-2">{times(med.evEbitda)}</td><td className="px-2">{times(med.evRevenue)}</td><td className="px-2">{times(med.pe)}</td><td className="px-2">{times(med.pb)}</td><td className="px-2">{pct(med.margin)}</td><td className="px-2">{times(med.leverage)}</td><td /></tr>
              </tbody>
            </table>
          </div>
          <div className="grid grid-cols-2 items-end gap-2 border-t border-neutral-800 p-3 sm:grid-cols-4">
            <NumberField label="EBITDA da empresa avaliada" value={ebitda} onChange={setEbitda} />
            <NumberField label="Dívida líquida da empresa avaliada" value={netDebt} onChange={setNetDebt} />
            <Stat label="EV pela mediana de EV/EBITDA" value={compact(implied)} />
            <Stat label="Valor das ações" value={compact(implied === null ? null : implied - (netDebt ?? 0))} />
          </div>
        </>
      )}
    </Panel>
  );
}

function Dcf({ symbol }: { symbol: string }) {
  const [ticker, setTicker] = useState(symbol);
  const [loaded, setLoaded] = useState("");
  const [notes, setNotes] = useState<string[]>([]);
  const [market, setMarket] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const utils = trpc.useUtils();
  // FCF, dívida e ações em milhões na tela
  const [v, setV] = useState<Record<string, number | null>>({ fcf: null, growth: 6, years: 5, terminal: 4, wacc: 13, netDebt: null, shares: null });
  const set = (k: string) => (x: number | null) => setV(p => ({ ...p, [k]: x }));

  const load = async (e: FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const { statements: s, multiples: m, unavailable } = await utils.terminal.company.fetch(ticker.trim());
      if (!s || !m) throw new Error(unavailable ?? "Sem demonstrações");
      const mi = (x: number | null) => (x === null ? null : Math.round(x / 1e3) / 1e3);
      setV(p => ({ ...p, fcf: mi(m.fcf), netDebt: mi(m.netDebt === null ? null : m.netDebt + (s.balance?.minorities ?? 0)), shares: mi(m.shares) }));
      setMarket(m.price);
      setLoaded(`${s.company}, 12 meses até ${s.ltm ? day(s.ltm.end) : "—"}, ${s.currency}`);
      setNotes([...s.notes, "O caixa livre carregado é caixa operacional menos capex, já descontados os juros pagos: some os juros líquidos de imposto para chegar ao fluxo da firma."]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Falha ao carregar");
    } finally {
      setLoading(false);
    }
  };

  const ready = Object.values(v).every(x => x !== null);
  let result: { r: ReturnType<typeof dcf>; s: ReturnType<typeof dcfSensitivity> } | null = null;
  let problem = "";
  if (ready) {
    try {
      const input = { baseFcf: v.fcf! * 1e6, growth: v.growth! / 100, years: Math.min(30, Math.max(1, Math.round(v.years!))), terminalGrowth: v.terminal! / 100, wacc: v.wacc! / 100, netDebt: v.netDebt! * 1e6, shares: v.shares! * 1e6 };
      result = { r: dcf(input), s: dcfSensitivity(input) };
    } catch (e) {
      problem = e instanceof Error ? e.message : String(e);
    }
  }
  return (
    <Panel title="Fluxo de caixa descontado" right={<span className="text-neutral-500">{loaded}</span>}>
      <form className="flex max-w-md gap-2 p-3" onSubmit={load}>
        <input aria-label="Ticker para carregar" className={inputClass} value={ticker} onChange={e => setTicker(e.target.value)} />
        <button className={`${buttonClass} whitespace-nowrap`} disabled={loading}>{loading ? "Carregando..." : "Carregar dados"}</button>
      </form>
      <div className="grid grid-cols-2 gap-2 px-3 pb-3 sm:grid-cols-4 lg:grid-cols-7">
        <NumberField label="Caixa livre base (mi)" value={v.fcf} onChange={set("fcf")} />
        <NumberField label="Crescimento % a.a." value={v.growth} onChange={set("growth")} />
        <NumberField label="Anos de projeção" value={v.years} onChange={set("years")} />
        <NumberField label="Perpetuidade % a.a." value={v.terminal} onChange={set("terminal")} />
        <NumberField label="WACC %" value={v.wacc} onChange={set("wacc")} />
        <NumberField label="Dívida líquida (mi)" value={v.netDebt} onChange={set("netDebt")} />
        <NumberField label="Ações (mi)" value={v.shares} onChange={set("shares")} />
      </div>
      {problem ? <Message error>{problem}</Message> : !result ? <Message>Carregue uma empresa ou preencha todos os campos. Crescimento, perpetuidade e WACC são premissas suas.</Message> : (
        <>
          <div className="grid grid-cols-2 gap-1 border-t border-neutral-800 p-2 sm:grid-cols-5">
            <Stat label="Valor da firma" value={compact(result.r.enterpriseValue)} />
            <Stat label="Valor das ações" value={compact(result.r.equityValue)} />
            <Stat label="Valor por ação" value={num(result.r.perShare)} className="text-amber-400" />
            <Stat label={market === null ? "Frente à cotação" : `Frente à cotação de ${price(market)}`} value={market === null ? "—" : signed(result.r.perShare / market - 1, n => pct(n))} className={market === null ? "" : tone(result.r.perShare / market - 1)} />
            <Stat label="Peso da perpetuidade" value={pct(result.r.terminalShare)} />
          </div>
          <div className="overflow-x-auto p-3">
            <table className="w-full max-w-2xl text-right text-xs tabular-nums">
              <caption className="pb-2 text-left text-neutral-500">Valor por ação conforme WACC (linhas) e perpetuidade (colunas)</caption>
              <thead className="text-neutral-500"><tr><th />{result.s.growths.map(g => <th key={g} className="px-2 py-1 font-normal">{pct(g)}</th>)}</tr></thead>
              <tbody>{result.s.grid.map((row, i) => (
                <tr key={i} className="border-t border-neutral-900"><th className="px-2 py-1 font-normal text-neutral-500">{pct(result!.s.waccs[i])}</th>{row.map((x, j) => <td key={j} className={`px-2 ${i === 2 && j === 2 ? "font-bold text-amber-400" : ""}`}>{num(x)}</td>)}</tr>
              ))}</tbody>
            </table>
          </div>
        </>
      )}
      <Notes items={notes} />
    </Panel>
  );
}

type Party = { netIncome: number | null; shares: number | null; price: number | null };
const EMPTY: Party = { netIncome: null, shares: null, price: null };

function Merger() {
  const utils = trpc.useUtils();
  const [tickers, setTickers] = useState({ a: "SLCE3", t: "AGRO3" });
  const [a, setA] = useState<Party>(EMPTY);
  const [t, setT] = useState<Party>(EMPTY);
  const [info, setInfo] = useState("");
  const [loading, setLoading] = useState(false);
  const [d, setD] = useState<Record<string, number | null>>({ premium: 30, stock: 50, cost: 14, tax: 34, synergies: 0, fees: 0 });
  const set = (k: string) => (x: number | null) => setD(p => ({ ...p, [k]: x }));

  const load = async (e: FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const [ra, rt] = await Promise.all([utils.terminal.company.fetch(tickers.a), utils.terminal.company.fetch(tickers.t)]);
      const party = (r: typeof ra, label: string): Party => {
        if (!r.statements || !r.multiples) throw new Error(`${label}: ${r.unavailable}`);
        if (r.multiples.shares === null || r.statements.ltm?.netIncome == null) throw new Error(`${label}: ${r.statements.notes[0] ?? "faltam lucro ou número de ações"}`);
        if (r.multiples.marketCap === null) throw new Error(`${label}: valor de mercado indisponível`);
        // Preço médio entre classes, coerente com o valor de mercado
        return { netIncome: r.statements.ltm.netIncome / 1e6, shares: r.multiples.shares / 1e6, price: r.multiples.marketCap / r.multiples.shares };
      };
      const pa = party(ra, tickers.a);
      const pt = party(rt, tickers.t);
      const from = rt.quote.currency;
      const to = ra.quote.currency;
      const fx = from === to ? 1 : await utils.terminal.fx.fetch({ from, to });
      setA(pa);
      setT({ netIncome: pt.netIncome! * fx, shares: pt.shares, price: pt.price! * fx });
      setInfo(`Valores em ${to}${fx === 1 ? "" : `, alvo convertido a ${num(fx, 4)}`}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Falha ao carregar");
    } finally {
      setLoading(false);
    }
  };

  const values = [...Object.values(a), ...Object.values(t), ...Object.values(d)];
  const valid = values.every(x => x !== null) && a.shares! > 0 && a.price! > 0 && t.shares! > 0 && t.price! > 0 && d.stock! >= 0 && d.stock! <= 100 && d.tax! >= 0 && d.tax! < 100;
  const r = valid
    ? mergerModel({
        acquirer: { netIncome: a.netIncome!, shares: a.shares!, price: a.price! },
        target: { netIncome: t.netIncome!, shares: t.shares!, price: t.price! },
        premium: d.premium! / 100, stockPct: d.stock! / 100, costOfDebt: d.cost! / 100, taxRate: d.tax! / 100, synergies: d.synergies!, fees: d.fees!,
      })
    : null;
  const party = (title: string, p: Party, setP: (p: Party) => void) => (
    <fieldset className="border border-neutral-800 p-3">
      <legend className="px-1 text-xs text-amber-500">{title}</legend>
      <div className="grid grid-cols-3 gap-2">
        <NumberField label="Lucro 12M (mi)" value={p.netIncome} onChange={x => setP({ ...p, netIncome: x })} />
        <NumberField label="Ações (mi)" value={p.shares} onChange={x => setP({ ...p, shares: x })} />
        <NumberField label="Preço" value={p.price} onChange={x => setP({ ...p, price: x })} />
      </div>
    </fieldset>
  );
  return (
    <Panel title="Acréscimo ou diluição de lucro por ação" right={<span className="text-neutral-500">{info}</span>}>
      <form className="grid max-w-2xl grid-cols-1 items-end gap-2 p-3 sm:grid-cols-3" onSubmit={load}>
        <Field label="Adquirente"><input required className={inputClass} value={tickers.a} onChange={e => setTickers(p => ({ ...p, a: e.target.value }))} /></Field>
        <Field label="Alvo"><input required className={inputClass} value={tickers.t} onChange={e => setTickers(p => ({ ...p, t: e.target.value }))} /></Field>
        <button className={buttonClass} disabled={loading}>{loading ? "Carregando..." : "Carregar dados"}</button>
      </form>
      <div className="grid grid-cols-1 gap-2 px-3 lg:grid-cols-2">{party("Adquirente", a, setA)}{party("Alvo", t, setT)}</div>
      <div className="grid grid-cols-2 gap-2 p-3 sm:grid-cols-3 lg:grid-cols-6">
        <NumberField label="Prêmio %" value={d.premium} onChange={set("premium")} />
        <NumberField label="Pago em ações %" value={d.stock} onChange={set("stock")} />
        <NumberField label="Custo da dívida nova %" value={d.cost} onChange={set("cost")} />
        <NumberField label="Imposto %" value={d.tax} onChange={set("tax")} />
        <NumberField label="Sinergias por ano (mi)" value={d.synergies} onChange={set("synergies")} />
        <NumberField label="Custos da operação (mi)" value={d.fees} onChange={set("fees")} />
      </div>
      {!r ? <Message>Carregue as duas empresas ou preencha todos os campos.</Message> : (
        <div className="grid grid-cols-2 gap-1 border-t border-neutral-800 p-2 sm:grid-cols-4">
          <Stat label="Preço ofertado por ação" value={price(r.offerPrice)} />
          <Stat label="Valor pago pelas ações" value={compact(r.equityPurchase * 1e6)} />
          <Stat label="Ações novas" value={compact(r.newShares * 1e6)} />
          <Stat label="Dívida nova" value={compact(r.newDebt * 1e6)} />
          <Stat label="Lucro por ação hoje" value={price(r.standaloneEps)} />
          <Stat label="Lucro por ação combinado" value={price(r.proFormaEps)} />
          <Stat label={r.accretion === null ? "Adquirente sem lucro" : r.accretion >= 0 ? "Acréscimo" : "Diluição"} value={signed(r.accretion, n => pct(n))} className={tone(r.accretion)} />
          <Stat label="Sinergia para empatar" value={compact(r.breakevenSynergies * 1e6)} />
          <Stat label="Fatia dos sócios do alvo" value={pct(r.targetOwnership)} />
        </div>
      )}
      <Notes items={["Não inclui amortização de ágio nem ajustes contábeis da compra."]} />
    </Panel>
  );
}
