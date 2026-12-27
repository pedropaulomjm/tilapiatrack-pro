import { useState, type ChangeEvent, type FormEvent } from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import type { Platform } from "@/lib/platform";
import { trpc } from "@/lib/trpc";
import { axis, buttonClass, chartTooltip, compact, day, Field, inputClass, Legend, Message, Notes, num, NumberField, Panel, pct, price, signed, Stat, stamp, tone, usePrivacy } from "./ui";

const CLASSES = { acoes: "Ações", etf_fundo: "ETFs e fundos", renda_fixa: "Renda fixa", caixa: "Caixa", cripto: "Cripto", alternativo: "Alternativos" } as const;
type AssetClass = keyof typeof CLASSES;
const MANUAL: AssetClass[] = ["renda_fixa", "caixa", "alternativo"];

function Allocation({ title, items, label }: { title: string; items: Array<{ key: string; weight: number }>; label: (k: string) => string }) {
  return (
    <Panel title={title}>
      <ul className="space-y-2 p-3 text-xs">
        {items.map(i => (
          <li key={i.key}>
            <div className="flex justify-between"><span>{label(i.key)}</span><span className="tabular-nums">{pct(i.weight)}</span></div>
            <div className="mt-1 h-1.5 bg-neutral-800"><div className="h-full bg-amber-500" style={{ width: `${Math.max(0, Math.min(1, i.weight)) * 100}%` }} /></div>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

/** Carteira fictícia para demonstração: quantidades e custos inventados, preços de mercado reais. */
const DEMO: Array<{ symbol: string; assetClass: AssetClass; quantity: number; avgCost: number; manualPrice: number | null; currency?: string }> = [
  { symbol: "ITUB4", assetClass: "acoes", quantity: 4000, avgCost: 33, manualPrice: null },
  { symbol: "PETR4", assetClass: "acoes", quantity: 3500, avgCost: 34, manualPrice: null },
  { symbol: "WEGE3", assetClass: "acoes", quantity: 2000, avgCost: 41, manualPrice: null },
  { symbol: "SLCE3", assetClass: "acoes", quantity: 5000, avgCost: 17.5, manualPrice: null },
  { symbol: "IVVB11", assetClass: "etf_fundo", quantity: 400, avgCost: 360, manualPrice: null },
  { symbol: "AAPL", assetClass: "acoes", quantity: 60, avgCost: 225, manualPrice: null },
  { symbol: "CDB de exemplo 2028", assetClass: "renda_fixa", quantity: 400, avgCost: 1000, manualPrice: 1085, currency: "BRL" },
];

export function WealthPanel({ clientId, onClient, onSelect, platform }: { platform?: Platform; clientId: number | null; onClient: (id: number | null) => void; onSelect: (s: string) => void }) {
  const utils = trpc.useUtils();
  const clients = trpc.terminal.clients.list.useQuery(undefined, { retry: false });
  const active = clients.data?.find(c => c.id === clientId) ?? clients.data?.[0];
  const report = trpc.terminal.clients.report.useQuery(active?.id ?? 0, { enabled: !!active, refetchInterval: 60_000, retry: 1 });
  const onError = (e: { message: string }) => void toast.error(e.message);
  const create = trpc.terminal.clients.create.useMutation({ onError, onSuccess: async r => { setName(""); await utils.terminal.clients.list.invalidate(); onClient(r.id); } });
  const remove = trpc.terminal.clients.remove.useMutation({ onError, onSuccess: () => { onClient(null); void utils.terminal.clients.list.invalidate(); } });
  const refresh = () => void utils.terminal.clients.report.invalidate();
  const add = trpc.terminal.clients.addPosition.useMutation({ onError, onSuccess: () => { setSymbol(""); setQuantity(null); setCost(null); setManualPrice(null); refresh(); } });
  const removePosition = trpc.terminal.clients.removePosition.useMutation({ onError, onSuccess: refresh });

  const [name, setName] = useState("");
  const [base, setBase] = useState("BRL");
  const [profile, setProfile] = useState<"conservador" | "moderado" | "arrojado">("moderado");
  const [symbol, setSymbol] = useState("");
  const [assetClass, setAssetClass] = useState<AssetClass>("acoes");
  const [quantity, setQuantity] = useState<number | null>(null);
  const [cost, setCost] = useState<number | null>(null);
  const [manualPrice, setManualPrice] = useState<number | null>(null);
  const [manualCurrency, setManualCurrency] = useState("BRL");
  const manual = MANUAL.includes(assetClass);
  const { hide } = usePrivacy();
  const label = (c: { id: number; name: string }) => hide(c.name, `Cliente ${(clients.data?.findIndex(x => x.id === c.id) ?? 0) + 1}`);
  const [loadingDemo, setLoadingDemo] = useState(false);
  const loadDemo = async () => {
    setLoadingDemo(true);
    try {
      const { id } = await create.mutateAsync({ name: "Exemplo (dados fictícios)", baseCurrency: "BRL", riskProfile: "moderado" });
      for (const p of DEMO) await add.mutateAsync({ clientId: id, ...p });
    } catch {
      // A mutação já mostrou o erro
    } finally {
      setLoadingDemo(false);
    }
  };
  const download = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([platform!.exportBackup()], { type: "application/json" }));
    a.download = `terminal-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const restore = async (e: ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const file = input.files?.[0];
    if (file && window.confirm("Restaurar o backup substitui todos os clientes e operações deste navegador. Continuar?")) {
      try {
        platform!.importBackup(await file.text());
        onClient(null);
        await utils.terminal.invalidate();
        toast.success("Backup restaurado.");
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Falha ao ler o arquivo");
      }
    }
    input.value = "";
  };

  const submitPosition = (e: FormEvent) => {
    e.preventDefault();
    if (!active) return;
    if (quantity === null || cost === null || (manual && manualPrice === null)) return void toast.error("Preencha quantidade, custo e preço com números válidos.");
    add.mutate({ clientId: active.id, symbol, assetClass, quantity, avgCost: cost, manualPrice: manual ? manualPrice : null, currency: manual ? manualCurrency : undefined });
  };

  if (clients.error) return <Message error>{clients.error.message}</Message>;
  const r = report.data;
  return (
    <div className="grid grid-cols-1 gap-2 xl:grid-cols-12">
      <div className="space-y-2 xl:col-span-3">
        <Panel title="Clientes">
          {clients.isLoading ? <Message>Carregando clientes...</Message> : !clients.data?.length && <Message>Cadastre o primeiro cliente abaixo.</Message>}
          <ul>
            {clients.data?.map(c => (
              <li key={c.id} className={`flex items-center border-b border-neutral-900 ${c.id === active?.id ? "bg-amber-950/40" : ""}`}>
                <button onClick={() => onClient(c.id)} className="min-w-0 flex-1 px-3 py-2 text-left text-xs">
                  <span className="block truncate font-bold">{label(c)}</span>
                  <span className="text-neutral-500">{c.baseCurrency}, perfil {c.riskProfile}</span>
                </button>
                <button
                  aria-label={`Excluir ${c.name}`}
                  className="p-3 text-neutral-600 hover:text-red-400"
                  onClick={() => window.confirm(`Excluir ${c.name} e todas as posições? Não dá para desfazer.`) && remove.mutate(c.id)}
                ><Trash2 className="h-3.5 w-3.5" /></button>
              </li>
            ))}
          </ul>
          <form className="space-y-2 p-3" onSubmit={e => { e.preventDefault(); create.mutate({ name, baseCurrency: base, riskProfile: profile }); }}>
            <Field label="Nome do cliente"><input required className={inputClass} value={name} onChange={e => setName(e.target.value)} /></Field>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Moeda-base"><select className={inputClass} value={base} onChange={e => setBase(e.target.value)}>{["BRL", "USD", "EUR", "GBP", "CHF"].map(c => <option key={c}>{c}</option>)}</select></Field>
              <Field label="Perfil"><select className={inputClass} value={profile} onChange={e => setProfile(e.target.value as typeof profile)}><option value="conservador">Conservador</option><option value="moderado">Moderado</option><option value="arrojado">Arrojado</option></select></Field>
            </div>
            <button className={buttonClass} disabled={create.isPending}>Cadastrar cliente</button>
            {clients.data?.length === 0 && <button type="button" className="ml-3 text-xs text-neutral-400 underline hover:text-amber-400" disabled={loadingDemo} onClick={() => void loadDemo()}>{loadingDemo ? "Montando..." : "Usar carteira de exemplo"}</button>}
          </form>
        </Panel>
        {platform && (
          <Panel title="Backup">
            <div className="space-y-2 p-3 text-xs">
              <p className="text-neutral-400">Clientes e operações ficam só neste navegador. Limpar os dados do navegador apaga tudo: guarde uma cópia.</p>
              <div className="flex flex-wrap items-center gap-2">
                <button className={buttonClass} onClick={download}>Baixar cópia</button>
                <label className="cursor-pointer text-neutral-400 underline hover:text-amber-400">Restaurar<input type="file" accept="application/json,.json" className="sr-only" onChange={e => void restore(e)} /></label>
              </div>
            </div>
          </Panel>
        )}
        {!!r?.rows.length && <Allocation title="Por classe" items={r.byClass} label={k => CLASSES[k as AssetClass]} />}
        {!!r?.rows.length && <Allocation title="Por moeda" items={r.byCurrency} label={k => k} />}
      </div>

      <div className="space-y-2 xl:col-span-9">
        {active && (
          <>
            <Panel title={`Carteira: ${label(active)}`} right={<span className="text-neutral-500">Valores em {active.baseCurrency}</span>}>
              {report.isLoading ? <Message>Calculando carteira...</Message>
              : report.error ? <Message error>{report.error.message}</Message>
              : !r?.rows.length ? <Message>Sem posições. Adicione a primeira abaixo.</Message>
              : (
                <>
                  <div className="grid grid-cols-2 gap-1 p-2 sm:grid-cols-3">
                    <Stat label="Patrimônio" value={num(r.total)} />
                    <Stat label="Resultado sobre o custo" value={signed(r.pnl, num)} className={tone(r.pnl)} />
                    <Stat label="Variação da última sessão" value={signed(r.dayChange, num)} className={tone(r.dayChange)} />
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-right text-xs tabular-nums">
                      <thead className="text-neutral-500"><tr>
                        <th className="px-3 py-1.5 text-left font-normal">Ativo</th>
                        {["Quantidade", "Custo médio", "Preço", "Valor", "Peso", "Resultado"].map(h => <th key={h} className="px-2 font-normal">{h}</th>)}<th />
                      </tr></thead>
                      <tbody>
                        {r.rows.map(p => (
                          <tr key={p.id} className="border-t border-neutral-900">
                            <td className="px-3 py-1.5 text-left">
                              {p.manual ? <span className="font-bold">{p.symbol}</span> : <button className="font-bold hover:text-amber-400" onClick={() => onSelect(p.symbol)}>{p.symbol}</button>}
                              <span className="block text-[11px] text-neutral-500">{p.error ? <span className="text-red-400">{p.error}</span> : p.manual ? CLASSES[p.assetClass] : p.name}</span>
                            </td>
                            <td className="px-2">{p.quantity.toLocaleString("pt-BR", { maximumFractionDigits: 8 })}</td>
                            <td className="px-2">{price(p.avgCost)}</td>
                            <td className="px-2">{price(p.price)} <span className="text-neutral-500">{p.currency}</span><span className="block text-[10px] text-neutral-600">{p.manual ? "informado" : p.priceAsOf && stamp(p.priceAsOf)}</span></td>
                            <td className="px-2">{num(p.value)}</td>
                            <td className="px-2">{pct(p.weight)}</td>
                            <td className={`px-2 ${tone(p.pnl)}`}>{signed(p.pnl, num)}<span className="block text-[11px]">{signed(p.pnlPct, n => pct(n))}</span></td>
                            <td><button aria-label={`Excluir posição ${p.symbol}`} className="p-2 text-neutral-600 hover:text-red-400" onClick={() => window.confirm(`Excluir a posição ${p.symbol}?`) && removePosition.mutate({ clientId: active.id, id: p.id })}><Trash2 className="h-3.5 w-3.5" /></button></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <Notes items={r.warnings} />
                </>
              )}
            </Panel>

            {r?.risk && (
              <Panel title="Risco da carteira atual" right={<span className="text-neutral-500">Composição de hoje aplicada de {day(r.risk.from)} a {day(r.risk.to)}</span>}>
                <div className="grid grid-cols-2 gap-1 p-2 sm:grid-cols-3 lg:grid-cols-6">
                  <Stat label="Retorno anualizado" value={pct(r.risk.annualReturn)} className={tone(r.risk.annualReturn)} />
                  <Stat label="Volatilidade anual" value={pct(r.risk.annualVol)} />
                  <Stat label={r.riskFreeLabel ? `Sharpe sobre ${r.riskFreeLabel}` : "Sharpe"} value={num(r.risk.sharpe)} />
                  <Stat label={`Beta com ${r.benchmark}`} value={num(r.risk.beta)} />
                  <Stat label="Maior queda" value={pct(-r.risk.maxDrawdown)} />
                  <Stat label={`Perda em 1 dia ruim (VaR 95%)`} value={compact(r.risk.var95 * r.total)} />
                </div>
                <Legend items={[{ label: "Carteira", color: "#f59e0b" }, ...(r.risk.curve[0].benchmark === null ? [] : [{ label: r.benchmark, color: "#38bdf8" }])]} />
                <div className="h-[240px] p-2">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={r.risk.curve} margin={{ right: 40 }}>
                      <CartesianGrid vertical={false} stroke="#1f1f1f" />
                      <XAxis dataKey="date" {...axis} minTickGap={56} tickFormatter={day} />
                      <YAxis {...axis} width={56} tickFormatter={(v: number) => pct(v, 0)} />
                      <Tooltip {...chartTooltip} labelFormatter={day} formatter={(v: number, n: string) => [pct(v), n]} />
                      <Line dataKey="portfolio" name="Carteira" stroke="#f59e0b" strokeWidth={2} dot={false} isAnimationActive={false} />
                      <Line dataKey="benchmark" name={r.benchmark} stroke="#38bdf8" strokeWidth={1.5} dot={false} isAnimationActive={false} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
                <p className="px-3 pb-2 text-[11px] text-neutral-500">Simulação com a composição de hoje, não o histórico real do cliente. Rentabilidade passada não garante resultado futuro.</p>
              </Panel>
            )}

            <Panel title="Adicionar posição">
              <form onSubmit={submitPosition} className="grid grid-cols-2 items-end gap-2 p-3 sm:grid-cols-3 lg:grid-cols-7">
                <Field label="Classe"><select className={inputClass} value={assetClass} onChange={e => setAssetClass(e.target.value as AssetClass)}>{Object.entries(CLASSES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
                <Field label={manual ? "Descrição" : "Ticker"}><input required className={inputClass} placeholder={manual ? "CDB Banco X 2028" : "PETR4, AAPL, BTC-USD"} value={symbol} onChange={e => setSymbol(e.target.value)} /></Field>
                <NumberField label="Quantidade" value={quantity} onChange={setQuantity} />
                <NumberField label="Custo médio" value={cost} onChange={setCost} />
                {manual && <NumberField label="Preço atual" value={manualPrice} onChange={setManualPrice} />}
                {manual && <Field label="Moeda"><input required maxLength={3} className={inputClass} value={manualCurrency} onChange={e => setManualCurrency(e.target.value.toUpperCase())} /></Field>}
                <button className={buttonClass} disabled={add.isPending}>{add.isPending ? "Conferindo..." : "Adicionar"}</button>
              </form>
            </Panel>
          </>
        )}
      </div>
    </div>
  );
}
