import { and, desc, eq } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { maDeals, wealthClients, wealthPositions } from "../drizzle/schema";
import { getDb } from "./db";

/** Toda consulta é filtrada pelo dono: um usuário nunca vê nem altera dados de outro. */

async function database() {
  const db = await getDb();
  if (!db) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Banco de dados não configurado (DATABASE_URL)" });
  return db;
}

export async function listClients(userId: number) {
  return (await database()).select().from(wealthClients).where(eq(wealthClients.userId, userId)).orderBy(wealthClients.name);
}

export async function getClient(userId: number, id: number) {
  const [row] = await (await database())
    .select().from(wealthClients).where(and(eq(wealthClients.id, id), eq(wealthClients.userId, userId))).limit(1);
  if (!row) throw new TRPCError({ code: "NOT_FOUND", message: "Cliente não encontrado" });
  return row;
}

export async function createClient(userId: number, data: Omit<typeof wealthClients.$inferInsert, "id" | "userId">) {
  const [res] = await (await database()).insert(wealthClients).values({ ...data, userId });
  return { id: res.insertId };
}

export async function deleteClient(userId: number, id: number) {
  await getClient(userId, id);
  await (await database()).transaction(async tx => {
    await tx.delete(wealthPositions).where(eq(wealthPositions.clientId, id));
    await tx.delete(wealthClients).where(and(eq(wealthClients.id, id), eq(wealthClients.userId, userId)));
  });
}

export async function listPositions(userId: number, clientId: number) {
  await getClient(userId, clientId);
  return (await database()).select().from(wealthPositions).where(eq(wealthPositions.clientId, clientId));
}

export async function addPosition(userId: number, data: Omit<typeof wealthPositions.$inferInsert, "id">) {
  await getClient(userId, data.clientId);
  const [res] = await (await database()).insert(wealthPositions).values(data);
  return { id: res.insertId };
}

export async function deletePosition(userId: number, clientId: number, id: number) {
  await getClient(userId, clientId);
  await (await database())
    .delete(wealthPositions).where(and(eq(wealthPositions.id, id), eq(wealthPositions.clientId, clientId)));
}

export async function listDeals(userId: number) {
  return (await database()).select().from(maDeals).where(eq(maDeals.userId, userId)).orderBy(desc(maDeals.updatedAt));
}

export async function createDeal(userId: number, data: Omit<typeof maDeals.$inferInsert, "id" | "userId">) {
  const [res] = await (await database()).insert(maDeals).values({ ...data, userId });
  return { id: res.insertId };
}

export async function updateDeal(
  userId: number,
  id: number,
  data: Partial<Pick<typeof maDeals.$inferInsert, "stage" | "probability">>
) {
  await (await database()).update(maDeals).set(data).where(and(eq(maDeals.id, id), eq(maDeals.userId, userId)));
}

export async function deleteDeal(userId: number, id: number) {
  await (await database()).delete(maDeals).where(and(eq(maDeals.id, id), eq(maDeals.userId, userId)));
}
