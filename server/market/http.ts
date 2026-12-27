/** HTTP com timeout, cache em memória, deduplicação e saúde por fonte de dados. */

export type SourceStatus = { name: string; ok: boolean; lastSuccess: number | null; error: string | null };

const statuses = new Map<string, SourceStatus>();
const cache = new Map<string, { at: number; value: unknown }>();
const inflight = new Map<string, Promise<unknown>>();
const MAX_CACHE = 500;

export function getSourceStatuses(): SourceStatus[] {
  return Array.from(statuses.values());
}

/** Consultas com erro do cliente (ex.: ticker inexistente) não indicam fonte fora do ar. */
export class NotFoundError extends Error {}

export async function track<T>(source: string, fn: () => Promise<T>): Promise<T> {
  const prev = statuses.get(source);
  try {
    const value = await fn();
    statuses.set(source, { name: source, ok: true, lastSuccess: Date.now(), error: null });
    return value;
  } catch (error) {
    if (!(error instanceof NotFoundError)) {
      const message = error instanceof Error ? error.message : String(error);
      statuses.set(source, { name: source, ok: false, lastSuccess: prev?.lastSuccess ?? null, error: message });
    }
    throw error;
  }
}

export async function get(url: string, opts: { userAgent?: string; timeoutMs?: number } = {}): Promise<Response> {
  const res = await fetch(url, {
    headers: typeof window === "undefined" ? { "User-Agent": opts.userAgent ?? "Mozilla/5.0 (compatible; MarketTerminal/1.0)" } : undefined,
    signal: AbortSignal.timeout(opts.timeoutMs ?? 20_000),
  });
  if (res.status === 404) throw new NotFoundError(`Não encontrado: ${url.split("?")[0]}`);
  if (!res.ok) throw new Error(`HTTP ${res.status} de ${url.split("?")[0]}`);
  return res;
}

/** Só guarda sucessos: um erro nunca fica em cache nem é servido como dado. */
export async function cached<T>(key: string, ttlMs: number, fn: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.value as T;
  const pending = inflight.get(key);
  if (pending) return pending as Promise<T>;
  const p = fn()
    .then(value => {
      cache.delete(key);
      cache.set(key, { at: Date.now(), value });
      if (cache.size > MAX_CACHE) cache.delete(cache.keys().next().value!);
      return value;
    })
    .finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    })
  );
  return out;
}
