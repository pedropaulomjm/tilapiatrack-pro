import { TRPCClientError, type TRPCLink } from "@trpc/client";
import { observable } from "@trpc/server/observable";
import type { AppRouter } from "../../server/routers";
import { terminalRouter } from "../../server/terminalRouter";
import { createCallerFactory, router } from "./trpc-core";

/** Executa as rotas do terminal no próprio navegador, em vez de chamar um servidor. */
const local = router({ terminal: terminalRouter as any });
const caller = createCallerFactory(local)({ user: { id: 1 } });

export const localLink: TRPCLink<AppRouter> = () => ({ op }) =>
  observable(observer => {
    let active = true;
    const fn = op.path.split(".").reduce((node: any, key) => node[key], caller) as (input: unknown) => Promise<unknown>;
    fn(op.input).then(
      data => {
        if (!active) return;
        observer.next({ result: { type: "data", data } });
        observer.complete();
      },
      error => active && observer.error(TRPCClientError.from(error))
    );
    return () => void (active = false);
  });
