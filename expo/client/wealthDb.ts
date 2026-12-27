import { z } from "zod";
import type { MaDeal, WealthClient, WealthPosition } from "../../drizzle/schema";
import type * as Server from "../../server/wealthDb";

/** Clientes e operações guardados só neste navegador, com o mesmo contrato de server/wealthDb.ts. */
type Store = { version: 1; nextId: number; clients: WealthClient[]; positions: WealthPosition[]; deals: MaDeal[] };

const KEY = "terminal:carteiras";
const EMPTY: Store = { version: 1, nextId: 1, clients: [], positions: [], deals: [] };

function read(): Store {
  const text = localStorage.getItem(KEY);
  if (!text) return structuredClone(EMPTY);
  const s = JSON.parse(text) as Store;
  const dates = <T extends { createdAt: Date; updatedAt: Date }>(rows: T[]) =>
    rows.map(r => ({ ...r, createdAt: new Date(r.createdAt), updatedAt: new Date(r.updatedAt) }));
  return { ...s, clients: dates(s.clients), positions: dates(s.positions), deals: dates(s.deals) };
}

function change<T>(fn: (s: Store) => T): T {
  const s = read();
  const out = fn(s);
  localStorage.setItem(KEY, JSON.stringify(s));
  return out;
}

const base = { id: z.number().int().positive(), userId: z.number(), createdAt: z.string(), updatedAt: z.string() };
const decimal = z.string().regex(/^-?\d+(\.\d+)?$/);
const backup = z.object({
  version: z.literal(1),
  nextId: z.number().int().positive(),
  clients: z.array(z.object({ ...base, name: z.string(), baseCurrency: z.string().length(3), riskProfile: z.enum(["conservador", "moderado", "arrojado"]), notes: z.string().nullable() })),
  positions: z.array(z.object({
    id: base.id, clientId: base.id, symbol: z.string(), currency: z.string().length(3), quantity: decimal, avgCost: decimal, manualPrice: decimal.nullable(),
    assetClass: z.enum(["acoes", "etf_fundo", "renda_fixa", "caixa", "cripto", "alternativo"]), createdAt: z.string(), updatedAt: z.string(),
  })),
  deals: z.array(z.object({
    ...base, name: z.string(), target: z.string(), side: z.enum(["venda", "compra"]), counterparty: z.string().nullable(), currency: z.string().length(3),
    stage: z.enum(["prospeccao", "mandato", "marketing", "loi", "diligencia", "spa", "fechado", "perdido"]),
    enterpriseValue: decimal.nullable(), feePct: decimal.nullable(), probability: z.number(), notes: z.string().nullable(),
  })),
});

export const exportStore = () => JSON.stringify(read(), null, 2);
export function importStore(text: string): void {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    raw = null;
  }
  const parsed = backup.safeParse(raw);
  if (!parsed.success) throw new Error("Este arquivo não é um backup do terminal");
  const s = parsed.data;
  // Nunca reaproveita um número já usado, mesmo que o arquivo tenha sido editado à mão
  s.nextId = Math.max(s.nextId, ...[...s.clients, ...s.positions, ...s.deals].map(r => r.id + 1));
  localStorage.setItem(KEY, JSON.stringify(s));
}

const stamps = () => ({ createdAt: new Date(), updatedAt: new Date() });
const need = <T,>(row: T | undefined): T => {
  if (!row) throw new Error("Cliente não encontrado");
  return row;
};

export const listClients: typeof Server.listClients = async () => read().clients.sort((a, b) => a.name.localeCompare(b.name));
export const getClient: typeof Server.getClient = async (_u, id) => need(read().clients.find(c => c.id === id));
export const createClient: typeof Server.createClient = async (userId, d) =>
  change(s => {
    const id = s.nextId++;
    s.clients.push({ id, userId, name: d.name, baseCurrency: d.baseCurrency ?? "BRL", riskProfile: d.riskProfile ?? "moderado", notes: d.notes ?? null, ...stamps() });
    return { id };
  });
export const deleteClient: typeof Server.deleteClient = async (_u, id) =>
  change(s => {
    s.clients = s.clients.filter(c => c.id !== id);
    s.positions = s.positions.filter(p => p.clientId !== id);
  });

export const listPositions: typeof Server.listPositions = async (_u, clientId) => read().positions.filter(p => p.clientId === clientId);
export const addPosition: typeof Server.addPosition = async (_u, d) =>
  change(s => {
    need(s.clients.find(c => c.id === d.clientId));
    const id = s.nextId++;
    s.positions.push({ ...d, id, manualPrice: d.manualPrice ?? null, ...stamps() });
    return { id };
  });
export const deletePosition: typeof Server.deletePosition = async (_u, clientId, id) =>
  change(s => void (s.positions = s.positions.filter(p => p.id !== id || p.clientId !== clientId)));

export const listDeals: typeof Server.listDeals = async () => read().deals.sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
export const createDeal: typeof Server.createDeal = async (userId, d) =>
  change(s => {
    const id = s.nextId++;
    s.deals.push({
      id, userId, name: d.name, target: d.target, side: d.side, counterparty: d.counterparty ?? null, stage: d.stage ?? "prospeccao",
      currency: d.currency ?? "BRL", enterpriseValue: d.enterpriseValue ?? null, feePct: d.feePct ?? null, probability: d.probability ?? 10,
      notes: d.notes ?? null, ...stamps(),
    });
    return { id };
  });
export const updateDeal: typeof Server.updateDeal = async (_u, id, d) =>
  change(s => void (s.deals = s.deals.map(x => (x.id === id ? { ...x, ...d, updatedAt: new Date() } : x))));
export const deleteDeal: typeof Server.deleteDeal = async (_u, id) => change(s => void (s.deals = s.deals.filter(d => d.id !== id)));
