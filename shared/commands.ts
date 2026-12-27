/** Linha de comando e comandos falados do terminal: regras fixas, sem IA. */

export const FUNCTIONS = [
  ["mercado", "MERC", "Mercado"],
  ["mapa", "MAPA", "Mapa de calor"],
  ["juros", "JUROS", "Juros e moedas"],
  ["empresa", "EMP", "Empresa"],
  ["comparar", "COMP", "Comparar"],
  ["clientes", "CLI", "Clientes"],
  ["ma", "MA", "M&A"],
] as const;
export type View = (typeof FUNCTIONS)[number][0];
export type Command = { view: View; symbol?: string };
export type Asset = { symbol: string; name: string };

const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
const base = (symbol: string) => symbol.replace(/\.SA$/, "").toLowerCase();

/** "PETR4 COMP", "MAPA" ou "PETR4". Um ticker sozinho abre a empresa. */
export function parseCommand(text: string): Command | null {
  const parts = text.trim().toUpperCase().split(/\s+/).filter(Boolean);
  if (!parts.length || parts.length > 2) return null;
  const fn = (s: string) => FUNCTIONS.find(([, code]) => code === s)?.[0];
  const last = fn(parts[parts.length - 1]);
  if (parts.length === 1) return last ? { view: last } : /^[A-Z0-9.^=-]{1,20}$/.test(parts[0]) ? { view: "empresa", symbol: parts[0] } : null;
  return last && /^[A-Z0-9.^=-]{1,20}$/.test(parts[0]) ? { view: last, symbol: parts[0] } : null;
}

const VIEW_WORDS: Array<[RegExp, View]> = [
  [/\bmapa\b|\bcalor\b/, "mapa"],
  [/\bjuros\b|\bselic\b|\bmoedas\b|\bcambio\b|\bcurva\b/, "juros"],
  [/\bcompar/, "comparar"],
  [/\bclientes?\b|\bcarteiras?\b/, "clientes"],
  [/\bfus(ao|oes)\b|\baquisic|\bm&a\b|\bpipeline\b|\boperacoes\b/, "ma"],
  [/\bmercados?\b|\binicio\b|\bcotacoes\b/, "mercado"],
];
/** Palavras comuns demais para identificar um ativo pelo nome. */
const GENERIC = new Set(["banco", "brasil", "dolar", "energia", "acoes", "real", "bolsa", "anos", "group", "bdr"]);

export function findAsset<T extends Asset>(text: string, assets: T[]): T | null {
  const t = ` ${plain(text).replace(/[^a-z0-9.^=&-]+/g, " ")} `;
  const joined = t.replace(/ (\d{1,2}) /g, "$1 "); // "petr 4", como o ditado costuma transcrever
  const bySymbol = assets.find(a => t.includes(` ${base(a.symbol)} `) && base(a.symbol).length > 2) ?? assets.find(a => joined.includes(` ${base(a.symbol)} `) && base(a.symbol).length > 2);
  if (bySymbol) return bySymbol;
  const scored = assets
    .map(a => {
      const words = plain(a.name).split(/[^a-z0-9]+/).filter(w => w.length > 2);
      const hits = words.filter(w => t.includes(` ${w} `));
      const strong = hits.some(w => !GENERIC.has(w)) || (words.length > 1 && hits.length === words.length) || (hits.length > 0 && words.indexOf(hits[0]) === 0 && words.length <= 2);
      return { a, score: strong ? hits.length / words.length + hits.length : 0 };
    })
    .filter(x => x.score > 0)
    .sort((x, y) => y.score - x.score);
  return scored[0]?.a ?? null;
}

/** Só navega com um verbo explícito, para não desviar perguntas destinadas à IA. */
export function parseNavigation(text: string, assets: Asset[]): Command | null {
  const t = plain(text);
  const verb = /^(abrir?|abra|mostrar?|mostre|ir para|va para|ver|comparar?|compare)\b/;
  if (!verb.test(t)) return null;
  const rest = t.replace(verb, "");
  const asset = findAsset(rest, assets);
  const view = /^compar/.test(t) ? "comparar" : VIEW_WORDS.find(([re]) => re.test(rest))?.[1];
  if (asset && (!view || view === "comparar")) return { view: view ?? "empresa", symbol: asset.symbol };
  return view ? { view } : null;
}
