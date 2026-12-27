import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { priceStats } from "../shared/finance";
import { protectedProcedure, router } from "./_core/trpc";
import { transcribeAudio } from "./_core/voiceTranscription";
import { askFable } from "./fable";
import { companyFilings, companyReport, filingsFeed } from "./market/company";
import { mapLimit, NotFoundError } from "./market/http";
import { getMacro, getRates } from "./market/macro";
import { analyzePortfolio } from "./market/portfolio";
import { normalizeSymbol } from "./market/universe";
import { fetchAdjustedYear, fetchHistory, fetchQuote, fetchNews, fxRate, searchSymbols } from "./market/yahoo";
import { getMarketSnapshot } from "./marketData";
import * as wealth from "./wealthDb";

const symbol = z.string().trim().min(1).max(20).regex(/^[A-Za-z0-9.^=\-]+$/, "Ticker inválido");
const currency = z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, "Use o código de 3 letras da moeda");
const id = z.number().int().positive();
const amount = z.number().finite().nonnegative().max(1e15);

/** Erro de fonte externa vira mensagem legível em vez de erro 500 genérico. */
async function external<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (error instanceof TRPCError) throw error;
    throw new TRPCError({
      code: error instanceof NotFoundError ? "NOT_FOUND" : "BAD_GATEWAY",
      message: error instanceof NotFoundError ? error.message || "Não encontrado" : `Fonte de dados indisponível: ${error instanceof Error ? error.message : error}`,
      cause: error,
    });
  }
}

const positionInput = z
  .object({
    clientId: id,
    symbol: z.string().trim().min(1).max(64),
    assetClass: z.enum(["acoes", "etf_fundo", "renda_fixa", "caixa", "cripto", "alternativo"]),
    currency: currency.optional(),
    quantity: z.number().finite().positive().max(1e15),
    avgCost: amount,
    manualPrice: amount.nullable(),
  })
  .refine(p => p.manualPrice === null || p.currency, "Informe a moeda do ativo com preço manual");

export const terminalRouter = router({
  snapshot: protectedProcedure.query(() => getMarketSnapshot()),
  macro: protectedProcedure.query(() => external(getMacro)),
  rates: protectedProcedure.query(() => external(getRates)),
  stats: protectedProcedure.input(symbol).query(({ input }) => external(async () => priceStats(await fetchAdjustedYear(normalizeSymbol(input))))),
  news: protectedProcedure.input(symbol).query(({ input }) => external(async () => {
    const s = normalizeSymbol(input);
    return fetchNews(s, (await fetchQuote(s)).name);
  })),
  search: protectedProcedure.input(z.string().trim().min(2).max(80)).query(({ input }) => external(() => searchSymbols(input))),
  quote: protectedProcedure.input(symbol).query(({ input }) => external(() => fetchQuote(normalizeSymbol(input)))),
  history: protectedProcedure
    .input(z.object({ symbol, range: z.enum(["1d", "5d", "1mo", "6mo", "1y", "5y"]) }))
    .query(({ input }) => external(() => fetchHistory(normalizeSymbol(input.symbol), input.range))),
  company: protectedProcedure.input(symbol).query(({ input }) => external(() => companyReport(input))),
  compare: protectedProcedure
    .input(z.array(symbol).min(1).max(12))
    .query(({ input }) =>
      mapLimit(input, 4, async s => {
        try {
          return { symbol: normalizeSymbol(s), report: await companyReport(s), error: null };
        } catch (error) {
          return { symbol: normalizeSymbol(s), report: null, error: error instanceof Error ? error.message : String(error) };
        }
      })
    ),
  fx: protectedProcedure.input(z.object({ from: currency, to: currency })).query(({ input }) => external(() => fxRate(input.from, input.to))),
  companyFilings: protectedProcedure.input(symbol).query(({ input }) => external(() => companyFilings(input))),
  filings: protectedProcedure
    .input(z.object({ dealsOnly: z.boolean(), query: z.string().trim().max(80).optional() }))
    .query(({ input }) => external(() => filingsFeed({ ...input, limit: 100 }))),

  clients: router({
    list: protectedProcedure.query(({ ctx }) => wealth.listClients(ctx.user.id)),
    create: protectedProcedure
      .input(z.object({
        name: z.string().trim().min(1).max(255),
        baseCurrency: currency,
        riskProfile: z.enum(["conservador", "moderado", "arrojado"]),
      }))
      .mutation(({ ctx, input }) => wealth.createClient(ctx.user.id, input)),
    remove: protectedProcedure.input(id).mutation(({ ctx, input }) => wealth.deleteClient(ctx.user.id, input)),
    report: protectedProcedure.input(id).query(async ({ ctx, input }) => {
      const client = await wealth.getClient(ctx.user.id, input);
      return external(async () => analyzePortfolio(client, await wealth.listPositions(ctx.user.id, input)));
    }),
    addPosition: protectedProcedure.input(positionInput).mutation(async ({ ctx, input }) => {
      let { symbol: name, currency: cur } = input;
      if (input.manualPrice === null) {
        // Confere na fonte que o ativo existe e grava a moeda em que ele é realmente cotado
        const q = await external(() => fetchQuote(normalizeSymbol(name)));
        name = q.symbol;
        cur = q.currency;
      }
      return wealth.addPosition(ctx.user.id, {
        clientId: input.clientId,
        symbol: name,
        assetClass: input.assetClass,
        currency: cur!,
        quantity: String(input.quantity),
        avgCost: String(input.avgCost),
        manualPrice: input.manualPrice === null ? null : String(input.manualPrice),
      });
    }),
    removePosition: protectedProcedure
      .input(z.object({ clientId: id, id }))
      .mutation(({ ctx, input }) => wealth.deletePosition(ctx.user.id, input.clientId, input.id)),
  }),

  deals: router({
    list: protectedProcedure.query(({ ctx }) => wealth.listDeals(ctx.user.id)),
    create: protectedProcedure
      .input(z.object({
        name: z.string().trim().min(1).max(255),
        target: z.string().trim().min(1).max(255),
        side: z.enum(["venda", "compra"]),
        currency,
        enterpriseValue: amount.nullable(),
        feePct: z.number().min(0).max(100).nullable(),
        probability: z.number().int().min(0).max(100),
      }))
      .mutation(({ ctx, input }) =>
        wealth.createDeal(ctx.user.id, {
          ...input,
          enterpriseValue: input.enterpriseValue === null ? null : String(input.enterpriseValue),
          feePct: input.feePct === null ? null : String(input.feePct),
        })
      ),
    update: protectedProcedure
      .input(z.object({
        id,
        stage: z.enum(["prospeccao", "mandato", "marketing", "loi", "diligencia", "spa", "fechado", "perdido"]),
        probability: z.number().int().min(0).max(100),
      }))
      .mutation(({ ctx, input: { id: dealId, ...data } }) => wealth.updateDeal(ctx.user.id, dealId, data)),
    remove: protectedProcedure.input(id).mutation(({ ctx, input }) => wealth.deleteDeal(ctx.user.id, input)),
  }),

  ask: protectedProcedure
    .input(z.object({
      messages: z.array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().min(1).max(8000) })).min(1).max(40),
      focus: z.string().max(300).optional(),
    }))
    .mutation(({ ctx, input }) => askFable(input.messages, ctx.user.id, input.focus)),

  transcribe: protectedProcedure
    .input(z.object({ audioBase64: z.string().min(1), mimeType: z.string().min(1), language: z.string().optional() }))
    .mutation(async ({ input }) => {
      const result = await transcribeAudio({
        audioUrl: `data:${input.mimeType};base64,${input.audioBase64}`,
        language: input.language ?? "pt",
      });
      if ("error" in result) throw new TRPCError({ code: "BAD_REQUEST", message: result.error, cause: result });
      return { text: result.text, language: result.language };
    }),
});
