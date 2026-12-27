import { initTRPC } from "@trpc/server";

/** Mesmo contrato do servidor, com um único usuário: quem está usando este navegador. */
const t = initTRPC.context<{ user: { id: number } }>().create({ allowOutsideOfServer: true });

export const router = t.router;
export const createCallerFactory = t.createCallerFactory;
export const protectedProcedure = t.procedure;
export const publicProcedure = t.procedure;
