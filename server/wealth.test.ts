import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as wealth from "./wealthDb";

/** Isolamento entre usuários: precisa de banco; sem DATABASE_URL é ignorado. */
describe.skipIf(!process.env.DATABASE_URL)("dados de clientes e operações", () => {
  const owner = 900_001;
  const other = 900_002;
  let clientId = 0;
  let dealId = 0;
  const position = () => ({ clientId, symbol: "PETR4.SA", assetClass: "acoes" as const, currency: "BRL", quantity: "10", avgCost: "30", manualPrice: null });

  beforeAll(async () => {
    clientId = (await wealth.createClient(owner, { name: "Teste", baseCurrency: "BRL" })).id;
    dealId = (await wealth.createDeal(owner, { name: "Projeto", target: "Alvo", side: "venda" })).id;
    await wealth.addPosition(owner, position());
  });
  afterAll(async () => {
    await wealth.deleteClient(owner, clientId);
    await wealth.deleteDeal(owner, dealId);
  });

  it("outro usuário não lê nem altera a carteira", async () => {
    expect(await wealth.listClients(other)).toEqual([]);
    await expect(wealth.listPositions(other, clientId)).rejects.toThrow("não encontrado");
    await expect(wealth.addPosition(other, position())).rejects.toThrow("não encontrado");
    await expect(wealth.deleteClient(other, clientId)).rejects.toThrow("não encontrado");
    expect(await wealth.listPositions(owner, clientId)).toHaveLength(1);
  });
  it("outro usuário não altera nem exclui operações", async () => {
    await wealth.updateDeal(other, dealId, { stage: "fechado" });
    await wealth.deleteDeal(other, dealId);
    expect((await wealth.listDeals(owner)).find(d => d.id === dealId)?.stage).toBe("prospeccao");
  });
});
