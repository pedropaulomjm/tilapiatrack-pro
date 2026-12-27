import { cached, get, track } from "../../server/market/http";

/** Arquivos gerados por build-data.ts e publicados junto com o site. */
export type Meta = { generatedAt: number };

export const loadData = <T>(source: string, file: string): Promise<T> =>
  cached(`data:${file}`, 60 * 60_000, () => track(source, async () => (await (await get(`/data/${file}`)).json()) as T));
