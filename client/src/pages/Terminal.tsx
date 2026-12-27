import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Activity, ArrowLeft, Eye, EyeOff } from "lucide-react";
import { Link } from "wouter";
import { FUNCTIONS, parseCommand, type Command, type View } from "@shared/commands";
import { normalizeSymbol } from "../../../server/market/universe";
import type { Quote } from "../../../server/marketData";
import { AssistantPanel } from "@/components/terminal/AssistantPanel";
import { CompanyPanel } from "@/components/terminal/CompanyPanel";
import { ComparePanel } from "@/components/terminal/ComparePanel";
import { DealsPanel } from "@/components/terminal/DealsPanel";
import { HeatmapPanel } from "@/components/terminal/HeatmapPanel";
import { MarketPanel } from "@/components/terminal/MarketPanel";
import { inputClass, num, price, PrivacyContext, signed, stamp, tone } from "@/components/terminal/ui";
import { RatesPanel } from "@/components/terminal/RatesPanel";
import { WealthPanel } from "@/components/terminal/WealthPanel";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useAuth } from "@/hooks/useAuth";
import type { Platform } from "@/lib/platform";
import { trpc } from "@/lib/trpc";

const TAPE = ["^BVSP", "^GSPC", "^IXIC", "USDBRL=X", "EURBRL=X", "BZ=F", "GC=F", "^TNX", "BTC-USD", "PETR4.SA", "VALE3.SA", "ITUB4.SA", "ZS=F", "ZC=F", "MOWI.OL", "AAPL", "NVDA"];

export default function Terminal() {
  const { isAuthenticated, loading, loginUrl } = useAuth();
  if (loading) return <div className="min-h-full bg-black" />;
  return isAuthenticated ? <Desk /> : (
    <div className="flex min-h-screen items-center justify-center bg-background">
      <Card className="w-full max-w-md">
        <CardHeader><CardTitle>Acesso Necessário</CardTitle></CardHeader>
        <CardContent>
          <p className="mb-6 text-sm text-muted-foreground">Faça login para acessar o Terminal de Mercado.</p>
          <Button asChild className="w-full"><a href={loginUrl}>Fazer Login</a></Button>
        </CardContent>
      </Card>
    </div>
  );
}

const CLOCKS = [["São Paulo", "America/Sao_Paulo"], ["Nova York", "America/New_York"], ["Londres", "Europe/London"], ["Tóquio", "Asia/Tokyo"]] as const;

function Clocks() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 10_000);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="hidden gap-4 text-xs tabular-nums text-neutral-400 xl:flex">
      {CLOCKS.map(([city, timeZone]) => <span key={city}>{city} <b className="text-neutral-200">{now.toLocaleTimeString("pt-BR", { timeZone, hour: "2-digit", minute: "2-digit" })}</b></span>)}
    </div>
  );
}

export function Desk({ platform }: { platform?: Platform }) {
  const [view, setView] = useState<View>("mercado");
  const [symbol, setSymbol] = useState("^BVSP");
  const [compared, setCompared] = useState(["^BVSP", "PETR4.SA", "VALE3.SA"]);
  const [clientId, setClientId] = useState<number | null>(null);
  const [privacy, setPrivacy] = useState(false);
  const [quotes, setQuotes] = useState<Record<string, Quote>>({});
  const [flashes, setFlashes] = useState<Record<string, "up" | "down">>({});
  const [socketUp, setSocketUp] = useState(false);
  const [dataAt, setDataAt] = useState<number | null>(null);
  // Com servidor, o preço chega por websocket e isto só atualiza a saúde das fontes. Sem servidor, é a fonte dos preços.
  const snapshot = trpc.terminal.snapshot.useQuery(undefined, { refetchInterval: 60_000 });

  const merge = useCallback((list: Quote[]) => {
    setQuotes(prev => {
      const next = { ...prev };
      const f: Record<string, "up" | "down"> = {};
      list.forEach(q => {
        const old = prev[q.symbol];
        // Nunca troca um preço por outro mais antigo
        if (old && q.asOf < old.asOf) return;
        if (old && old.price !== q.price) f[q.symbol] = q.price > old.price ? "up" : "down";
        next[q.symbol] = q;
      });
      if (Object.keys(f).length) setFlashes(f);
      return next;
    });
  }, []);
  useEffect(() => { if (snapshot.data) merge(snapshot.data.quotes); }, [snapshot.data, merge]);

  useEffect(() => {
    if (platform) return void platform.dataUpdatedAt().then(setDataAt, () => setDataAt(null));
    let close = () => {};
    let cancelled = false;
    void import("socket.io-client").then(({ io }) => {
      if (cancelled) return;
      const socket = io(window.location.origin, { transports: ["websocket", "polling"] });
      socket.on("connect", () => setSocketUp(true));
      socket.on("disconnect", () => setSocketUp(false));
      socket.on("market:tick", ({ quotes: list }: { quotes: Quote[] }) => merge(list));
      close = () => void socket.disconnect();
    });
    return () => { cancelled = true; close(); };
  }, [merge, platform]);

  const openCompany = useCallback((s: string) => { setSymbol(s); setView("empresa"); }, []);
  const run = useCallback((c: Command) => {
    const s = c.symbol && normalizeSymbol(c.symbol);
    if (s) {
      setSymbol(s);
      if (c.view === "comparar") setCompared(prev => (prev.includes(s) ? prev : [...prev.slice(-4), s]));
    }
    setView(c.view);
  }, []);
  const list = useMemo(() => {
    const order = new Map(snapshot.data?.quotes.map((q, i) => [q.symbol, i]));
    return Object.values(quotes).sort((a, b) => (order.get(a.symbol) ?? 1e9) - (order.get(b.symbol) ?? 1e9));
  }, [quotes, snapshot.data]);
  const tape = TAPE.flatMap(s => (quotes[s] ? [quotes[s]] : []));
  const openCount = list.filter(q => q.marketOpen).length;
  const fetchedAt = snapshot.data?.fetchedAt ?? null;
  const live = platform ? fetchedAt !== null && !snapshot.data?.sources.some(s => s.name === "Yahoo Finance" && !s.ok) : socketUp;
  const focus = (view === "clientes" ? `carteira do cliente ${clientId ?? "selecionado na lista"}` : `aba ${view}, ativo ${symbol}`)
    + (privacy ? ". Modo apresentação: há terceiros vendo a tela, não cite nomes de clientes nem de operações." : "");

  return (
    <PrivacyContext.Provider value={privacy}>
    <div className="min-h-screen bg-black font-mono text-sm text-neutral-200">
      <style>{`
        @keyframes terminal-flash-up { from { background-color: rgba(16,185,129,0.45); } }
        @keyframes terminal-flash-down { from { background-color: rgba(239,68,68,0.45); } }
        .flash-up { animation: terminal-flash-up 0.9s ease-out; }
        .flash-down { animation: terminal-flash-down 0.9s ease-out; }
      `}</style>
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-amber-600/40 bg-neutral-950 px-4 py-2">
        {!platform && <Link href="/" aria-label="Voltar ao TilapiaTrack" title="Voltar ao TilapiaTrack" className="text-neutral-400 hover:text-amber-400"><ArrowLeft className="h-4 w-4" /></Link>}
        <span className="flex items-center gap-2 font-bold tracking-widest text-amber-500"><Activity className="h-5 w-5" />TERMINAL</span>
        <CommandBar onRun={run} />
        <Clocks />
        <span className="ml-auto text-xs text-neutral-400">
          <span className={`mr-1.5 inline-block h-2 w-2 rounded-full ${live ? "bg-emerald-500" : "bg-red-500"}`} />
          {!live ? (fetchedAt ? "Cotações paradas" : "Conectando") : openCount ? `${openCount} ativos em negociação` : "Mercados fechados"}
          {fetchedAt && `, consulta ${stamp(fetchedAt)}`}
        </span>
      </header>
      <nav className="flex flex-wrap items-center gap-1 border-b border-neutral-800 bg-neutral-950 px-3 py-1" aria-label="Funções">
        {FUNCTIONS.map(([key, fn, label]) => (
          <button key={key} aria-current={view === key ? "page" : undefined} onClick={() => setView(key)} className={`px-2 py-1 text-xs ${view === key ? "bg-amber-500 font-bold text-black" : "text-neutral-300 hover:bg-neutral-800"}`}>
            {label} <span className={`hidden text-[10px] md:inline ${view === key ? "text-black/70" : "text-amber-600"}`}>{fn}</span>
          </button>
        ))}
        <button aria-pressed={privacy} onClick={() => setPrivacy(!privacy)} title="Troca nomes de clientes e operações por rótulos neutros" className={`ml-auto flex items-center gap-1.5 px-2 py-1 text-xs ${privacy ? "bg-emerald-700 text-white" : "text-neutral-400 hover:text-amber-400"}`}>
          {privacy ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}{privacy ? "Nomes ocultos" : "Ocultar nomes"}
        </button>
      </nav>
      <div className="flex gap-6 overflow-x-auto whitespace-nowrap border-b border-neutral-800 px-4 py-1 text-xs tabular-nums [scrollbar-width:none]">
        {tape.map(q => (
          <button key={q.symbol} onClick={() => { setSymbol(q.symbol); setView("mercado"); }} className="hover:text-amber-400">
            <b>{q.symbol.replace(/\.SA$/, "")}</b> {price(q.price)} <span className={tone(q.changePct)}>{signed(q.changePct, n => `${num(n)}%`)}</span>
          </button>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-2 p-2 2xl:grid-cols-[minmax(0,1fr)_340px]">
        <main className="min-w-0">
          {view === "mercado" && <MarketPanel quotes={list} sources={snapshot.data?.sources ?? []} symbol={symbol} onSelect={setSymbol} onOpenCompany={openCompany} flashes={flashes} />}
          {view === "mapa" && <HeatmapPanel quotes={list} onSelect={openCompany} />}
          {view === "juros" && <RatesPanel quotes={list} onSelect={openCompany} />}
          {view === "empresa" && <CompanyPanel symbol={symbol} onSelect={openCompany} />}
          {view === "comparar" && <ComparePanel symbols={compared} onChange={setCompared} onSelect={openCompany} />}
          {view === "clientes" && <WealthPanel clientId={clientId} onClient={setClientId} onSelect={openCompany} platform={platform} />}
          {view === "ma" && <DealsPanel symbol={symbol} onSelect={openCompany} />}
        </main>
        <AssistantPanel focus={focus} quotes={list} onCommand={run} platform={platform} />
      </div>
      <footer className="px-3 pb-3 text-[11px] text-neutral-500">
        Cotações e notícias: Yahoo Finance, com possível atraso; não use para enviar ordens. Balanços: CVM e SEC. Juros e câmbio: Banco Central e FRED.
        {dataAt && ` Balanços, fatos relevantes e juros gerados em ${new Date(dataAt).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}.`}
        {" "}Material informativo, não é recomendação de investimento.
      </footer>
    </div>
    </PrivacyContext.Provider>
  );
}

function CommandBar({ onRun }: { onRun: (c: Command) => void }) {
  const [text, setText] = useState("");
  const [term, setTerm] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setTerm(text.trim()), 300);
    return () => clearTimeout(t);
  }, [text]);
  const results = trpc.terminal.search.useQuery(term, { enabled: term.length >= 2, retry: false });
  const go = (c: Command) => { setText(""); setTerm(""); onRun(c); };
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const focusBar = (e: KeyboardEvent) => {
      if (e.key !== "/" || (e.target as HTMLElement).closest("input, textarea, select")) return;
      e.preventDefault();
      input.current?.focus();
    };
    window.addEventListener("keydown", focusBar);
    return () => window.removeEventListener("keydown", focusBar);
  }, []);
  const submit = (e: FormEvent) => { e.preventDefault(); 
    const command = parseCommand(text) ?? (results.data?.[0] && { view: "empresa" as const, symbol: results.data[0].symbol });
    if (command) go(command);
  };
  return (
    <form onSubmit={submit} className="relative w-full sm:w-80">
      <input ref={input} aria-label="Linha de comando" className={inputClass} placeholder="PETR4 COMP, MAPA ou nome da empresa   /" value={text} onChange={e => setText(e.target.value)} onKeyDown={e => e.key === "Escape" && setText("")} />
      {text.trim().length >= 2 && term && (
        <ul className="absolute z-20 mt-1 w-full border border-neutral-700 bg-neutral-950 text-xs shadow-xl">
          {results.data?.map(r => (
            <li key={r.symbol}><button type="button" onClick={() => go({ view: "empresa", symbol: r.symbol })} className="block w-full px-2 py-1.5 text-left hover:bg-neutral-800"><b>{r.symbol}</b> <span className="text-neutral-400">{r.name}, {r.exchange}</span></button></li>
          ))}
          {results.data?.length === 0 && <li className="px-2 py-1.5 text-neutral-500">Nada encontrado</li>}
          {results.error && <li className="px-2 py-1.5 text-red-400">{results.error.message}</li>}
        </ul>
      )}
    </form>
  );
}
