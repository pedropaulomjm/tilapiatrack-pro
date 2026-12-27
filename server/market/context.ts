import { getMacro } from "./macro";
import type { Quote } from "./yahoo";

/** Resumo em texto para o assistente, sempre com o horário de cada dado. */
export async function marketContextText(quotes: Quote[]): Promise<string> {
  const macro = await getMacro().catch(() => []);
  const q = quotes.map(
    x =>
      `${x.symbol} (${x.name}): ${x.price} ${x.currency}${x.changePct === null ? "" : ` ${x.changePct >= 0 ? "+" : ""}${x.changePct.toFixed(2)}%`}` +
      ` [${new Date(x.asOf).toISOString().slice(0, 16)}Z${x.marketOpen ? "" : ", mercado fechado"}]`
  );
  const m = macro.map(x => `${x.label}: ${x.value} ${x.unit} (${x.date}, ${x.source})`);
  return `Agora: ${new Date().toISOString()}\nCotações (Yahoo Finance):\n${q.join("\n") || "indisponíveis"}\n\nMacro:\n${m.join("\n") || "indisponível"}`;
}
