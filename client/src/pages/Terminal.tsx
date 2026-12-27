import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Activity, ArrowLeft } from "lucide-react";
import { Link } from "wouter";
import { io, type Socket } from "socket.io-client";
import type { Quote } from "../../../server/marketData";
import { AssistantPanel } from "@/components/terminal/AssistantPanel";
import { CompanyPanel } from "@/components/terminal/CompanyPanel";
import { DealsPanel } from "@/components/terminal/DealsPanel";
import { MarketPanel } from "@/components/terminal/MarketPanel";
import { inputClass, num, price, signed, stamp, Tabs, tone } from "@/components/terminal/ui";
import { WealthPanel } from "@/components/terminal/WealthPanel";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useAuth } from "@/hooks/useAuth";
import { trpc } from "@/lib/trpc";

const VIEWS = [["mercado", "Mercado"], ["empresa", "Empresa"], ["clientes", "Clientes"], ["ma", "M&A"]] as const;
type View = (typeof VIEWS)[number][0];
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

function Desk() {
  const [view, setView] = useState<View>("mercado");
  const [symbol, setSymbol] = useState("^BVSP");
  const [clientId, setClientId] = useState<number | null>(null);
  const [quotes, setQuotes] = useState<Record<string, Quote>>({});
  const [flashes, setFlashes] = useState<Record<string, "up" | "down">>({});
  const [connected, setConnected] = useState(false);
  // Recarrega de tempos em tempos para atualizar a saúde das fontes e cobrir queda do websocket
  const snapshot = trpc.terminal.snapshot.useQuery(undefined, { refetchInterval: 60_000 });

  const merge = useCallback((list: Quote[]) => {
    setQuotes(prev => {
      const next = { ...prev };
      // Nunca troca um preço por outro mais antigo
      list.forEach(q => (!next[q.symbol] || q.asOf >= next[q.symbol].asOf) && (next[q.symbol] = q));
      return next;
    });
  }, []);
  useEffect(() => { if (snapshot.data) merge(snapshot.data.quotes); }, [snapshot.data, merge]);

  useEffect(() => {
    const socket: Socket = io(window.location.origin, { transports: ["websocket", "polling"] });
    socket.on("connect", () => setConnected(true));
    socket.on("disconnect", () => setConnected(false));
    socket.on("market:tick", ({ quotes: list }: { quotes: Quote[] }) => {
      setQuotes(prev => {
        const f: Record<string, "up" | "down"> = {};
        list.forEach(q => {
          const old = prev[q.symbol];
          if (old && old.price !== q.price) f[q.symbol] = q.price > old.price ? "up" : "down";
        });
        setFlashes(f);
        return prev;
      });
      merge(list);
    });
    return () => void socket.disconnect();
  }, [merge]);

  const openCompany = useCallback((s: string) => { setSymbol(s); setView("empresa"); }, []);
  const list = useMemo(() => {
    const order = new Map(snapshot.data?.quotes.map((q, i) => [q.symbol, i]));
    return Object.values(quotes).sort((a, b) => (order.get(a.symbol) ?? 1e9) - (order.get(b.symbol) ?? 1e9));
  }, [quotes, snapshot.data]);
  const tape = TAPE.flatMap(s => (quotes[s] ? [quotes[s]] : []));
  const openCount = list.filter(q => q.marketOpen).length;
  const focus = view === "clientes" ? `carteira do cliente ${clientId ?? "selecionado na lista"}` : `aba ${view}, ativo ${symbol}`;

  return (
    <div className="min-h-screen bg-black font-mono text-sm text-neutral-200">
      <style>{`
        @keyframes terminal-flash-up { from { background-color: rgba(16,185,129,0.45); } }
        @keyframes terminal-flash-down { from { background-color: rgba(239,68,68,0.45); } }
        .flash-up { animation: terminal-flash-up 0.9s ease-out; }
        .flash-down { animation: terminal-flash-down 0.9s ease-out; }
      `}</style>
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-amber-600/40 bg-neutral-950 px-4 py-2">
        <Link href="/" aria-label="Voltar ao TilapiaTrack" title="Voltar ao TilapiaTrack" className="text-neutral-400 hover:text-amber-400"><ArrowLeft className="h-4 w-4" /></Link>
        <span className="flex items-center gap-2 font-bold tracking-widest text-amber-500"><Activity className="h-5 w-5" />TERMINAL</span>
        <Tabs items={VIEWS} value={view} onChange={setView} />
        <CommandBar onOpen={openCompany} />
        <span className="ml-auto text-xs text-neutral-400">
          <span className={`mr-1.5 inline-block h-2 w-2 rounded-full ${connected ? "bg-emerald-500" : "bg-red-500"}`} />
          {!connected ? "Reconectando" : openCount ? `${openCount} ativos em negociação` : "Mercados fechados"}
          {snapshot.data?.fetchedAt && `, consulta ${stamp(snapshot.data.fetchedAt)}`}
        </span>
      </header>
      <div className="flex gap-6 overflow-x-auto whitespace-nowrap border-b border-neutral-800 bg-neutral-950 px-4 py-1.5 text-xs tabular-nums">
        {tape.map(q => (
          <button key={q.symbol} onClick={() => { setSymbol(q.symbol); setView("mercado"); }} className="hover:text-amber-400">
            <b>{q.symbol}</b> {price(q.price)} <span className={tone(q.changePct)}>{signed(q.changePct, n => `${num(n)}%`)}</span>
          </button>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-2 p-2 2xl:grid-cols-[minmax(0,1fr)_380px]">
        <main className="min-w-0">
          {view === "mercado" && <MarketPanel quotes={list} sources={snapshot.data?.sources ?? []} symbol={symbol} onSelect={setSymbol} onOpenCompany={openCompany} flashes={flashes} />}
          {view === "empresa" && <CompanyPanel symbol={symbol} onSelect={openCompany} />}
          {view === "clientes" && <WealthPanel clientId={clientId} onClient={setClientId} onSelect={openCompany} />}
          {view === "ma" && <DealsPanel symbol={symbol} onSelect={openCompany} />}
        </main>
        <AssistantPanel focus={focus} />
      </div>
      <footer className="px-3 pb-3 text-[11px] text-neutral-500">
        Cotações: Yahoo Finance, com possível atraso; não use para enviar ordens. Balanços: CVM e SEC. Juros e câmbio: Banco Central e FRED.
      </footer>
    </div>
  );
}

function CommandBar({ onOpen }: { onOpen: (symbol: string) => void }) {
  const [text, setText] = useState("");
  const [term, setTerm] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setTerm(text.trim()), 300);
    return () => clearTimeout(t);
  }, [text]);
  const results = trpc.terminal.search.useQuery(term, { enabled: term.length >= 2, retry: false });
  const go = (s: string) => { setText(""); setTerm(""); onOpen(s); };
  const submit = (e: FormEvent) => { e.preventDefault(); if (text.trim()) go(text.trim().toUpperCase()); };
  return (
    <form onSubmit={submit} className="relative w-full sm:w-72">
      <input aria-label="Buscar ativo" className={inputClass} placeholder="Ticker + Enter, ou nome da empresa" value={text} onChange={e => setText(e.target.value)} onKeyDown={e => e.key === "Escape" && setText("")} />
      {text.trim().length >= 2 && term && (
        <ul className="absolute z-20 mt-1 w-full border border-neutral-700 bg-neutral-950 text-xs shadow-xl">
          {results.data?.map(r => (
            <li key={r.symbol}><button type="button" onClick={() => go(r.symbol)} className="block w-full px-2 py-1.5 text-left hover:bg-neutral-800"><b>{r.symbol}</b> <span className="text-neutral-400">{r.name}, {r.exchange}</span></button></li>
          ))}
          {results.data?.length === 0 && <li className="px-2 py-1.5 text-neutral-500">Nada encontrado</li>}
          {results.error && <li className="px-2 py-1.5 text-red-400">{results.error.message}</li>}
        </ul>
      )}
    </form>
  );
}
