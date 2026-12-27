import { createContext, useContext, useState, type ReactNode } from "react";
import { parseNumber } from "@shared/finance";

export const LOCALE = "pt-BR";
const DASH = "—";

/** Modo apresentação: troca nomes de clientes e operações por rótulos neutros na tela. */
export const PrivacyContext = createContext(false);
export function usePrivacy() {
  const on = useContext(PrivacyContext);
  return { on, hide: (real: string, label: string) => (on ? label : real) };
}

export function num(v: number | null | undefined, digits = 2): string {
  return v == null || !Number.isFinite(v)
    ? DASH
    : v.toLocaleString(LOCALE, { minimumFractionDigits: digits, maximumFractionDigits: digits });
}
export const price = (v: number | null | undefined) => num(v, v != null && Math.abs(v) < 10 ? 4 : 2);
/** Recebe fração: 0.12 -> 12,0%. */
export const pct = (v: number | null | undefined, digits = 1) => (v == null || !Number.isFinite(v) ? DASH : `${num(v * 100, digits)}%`);
export const signed = (v: number | null | undefined, f: (n: number) => string) => (v == null ? DASH : `${v > 0 ? "+" : ""}${f(v)}`);
export const times = (v: number | null | undefined) => (v == null ? DASH : `${num(v, 1)}x`);
export function compact(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return DASH;
  const a = Math.abs(v);
  const [d, s] = a >= 1e12 ? [1e12, " tri"] : a >= 1e9 ? [1e9, " bi"] : a >= 1e6 ? [1e6, " mi"] : a >= 1e3 ? [1e3, " mil"] : [1, ""];
  return `${num(v / d, a >= 1e3 ? 2 : 0)}${s}`;
}
export const day = (iso: string) => iso.split("-").reverse().join("/");
/** Hora se for hoje; senão a data, para não confundir fechamento antigo com preço de agora. */
export function stamp(ms: number): string {
  const d = new Date(ms);
  return d.toDateString() === new Date().toDateString()
    ? d.toLocaleTimeString(LOCALE, { hour: "2-digit", minute: "2-digit" })
    : d.toLocaleDateString(LOCALE, { day: "2-digit", month: "2-digit" });
}
export const tone = (v: number | null | undefined) => (!v ? "text-neutral-400" : v > 0 ? "text-emerald-400" : "text-red-400");

export function Panel({ title, right, children, className = "" }: { title: ReactNode; right?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`min-w-0 border border-neutral-800 bg-neutral-950 ${className}`}>
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-600/30 bg-neutral-900 px-3 py-1 text-xs">
        <h2 className="font-bold uppercase text-amber-500">{title}</h2>
        {right}
      </header>
      {children}
    </section>
  );
}

export function Tabs<T extends string>({ items, value, onChange }: { items: ReadonlyArray<readonly [T, string]>; value: T; onChange: (v: T) => void }) {
  return (
    <div className="flex flex-wrap gap-1" role="tablist">
      {items.map(([key, label]) => (
        <button
          key={key}
          role="tab"
          aria-selected={value === key}
          onClick={() => onChange(key)}
          className={`px-2 py-0.5 text-xs ${value === key ? "bg-amber-500 font-bold text-black" : "text-neutral-400 hover:text-amber-400"}`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

export const inputClass =
  "h-8 w-full min-w-0 border border-neutral-700 bg-black px-2 text-xs text-neutral-100 placeholder:text-neutral-600 focus:border-amber-500 focus:outline-none";
export const buttonClass = "h-8 border border-amber-600 bg-amber-950/50 px-3 text-xs text-amber-400 hover:bg-amber-900/50 disabled:opacity-40";

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block min-w-0 text-[11px] text-neutral-400">
      <span className="mb-1 block">{label}</span>
      {children}
    </label>
  );
}

/** Campo numérico que preserva o que o usuário digita (vírgula, campo vazio). */
export function NumberField({ label, value, onChange }: { label: string; value: number | null; onChange: (v: number | null) => void }) {
  const [text, setText] = useState(value === null ? "" : value.toLocaleString(LOCALE, { maximumFractionDigits: 6 }));
  const [last, setLast] = useState(value);
  if (value !== last) {
    // Valor mudou por fora (ex.: preenchido pelos dados da empresa)
    setLast(value);
    if (parseNumber(text) !== value) setText(value === null ? "" : value.toLocaleString(LOCALE, { maximumFractionDigits: 6 }));
  }
  return (
    <Field label={label}>
      <input
        inputMode="decimal"
        value={text}
        className={`${inputClass} tabular-nums invalid:border-red-500`}
        onChange={e => {
          setText(e.target.value);
          const v = parseNumber(e.target.value);
          // Texto que não é número bloqueia o envio em vez de virar campo vazio
          e.target.setCustomValidity(e.target.value.trim() && v === null ? "Número inválido" : "");
          setLast(v);
          onChange(v);
        }}
      />
    </Field>
  );
}

export function Stat({ label, value, className = "text-neutral-100" }: { label: string; value: ReactNode; className?: string }) {
  return (
    <div className="min-w-0 border border-neutral-900 px-2 py-1.5">
      <div className="text-[11px] leading-tight text-neutral-500">{label}</div>
      <div className={`truncate text-sm font-bold tabular-nums ${className}`}>{value}</div>
    </div>
  );
}

export const Message = ({ children, error }: { children: ReactNode; error?: boolean }) => (
  <p className={`px-3 py-5 text-center text-xs ${error ? "text-red-400" : "text-neutral-500"}`}>{children}</p>
);

export const Notes = ({ items }: { items: string[] }) =>
  items.length ? (
    <ul className="space-y-1 border-t border-neutral-800 px-3 py-2 text-[11px] text-amber-200/80">
      {items.map(n => <li key={n}>Atenção: {n}</li>)}
    </ul>
  ) : null;

/** Posição do preço entre a mínima e a máxima. */
export function RangeBar({ low, high, value, label }: { low: number | null; high: number | null; value: number; label: string }) {
  if (low === null || high === null || high <= low) return null;
  const x = Math.max(0, Math.min(1, (value - low) / (high - low))) * 100;
  return (
    <div className="relative h-1 w-full min-w-10 bg-neutral-800" role="img" aria-label={`${label}: ${num(x, 0)}% entre mínima e máxima`} title={high === 1 && low === 0 ? label : `${label}: ${price(low)} a ${price(high)}`}>
      <span className="absolute -top-0.5 h-2 w-0.5 bg-amber-400" style={{ left: `calc(${x}% - 1px)` }} />
    </div>
  );
}

export const chartTooltip = {
  contentStyle: { background: "#0a0a0a", border: "1px solid #404040", fontSize: 12 },
  labelStyle: { color: "#a3a3a3" },
} as const;
export const axis = { stroke: "#404040", tick: { fontSize: 11, fill: "#a3a3a3" } } as const;

export const Legend = ({ items }: { items: Array<{ label: string; color: string; dash?: boolean }> }) => (
  <ul className="flex flex-wrap gap-x-4 gap-y-1 px-3 pt-2 text-[11px] text-neutral-300">
    {items.map(i => (
      <li key={i.label} className="flex items-center gap-1.5">
        <span className="w-4 border-t-2" style={{ borderColor: i.color, borderStyle: i.dash ? "dashed" : "solid" }} />{i.label}
      </li>
    ))}
  </ul>
);
