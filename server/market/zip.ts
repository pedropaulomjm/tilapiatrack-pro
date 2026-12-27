import { Readable } from "node:stream";
import readline from "node:readline";
import { createInflateRaw } from "node:zlib";

/** Leitor mínimo de ZIP: percorre as linhas de um CSV interno sem carregar o arquivo todo na memória. */
export function zipEntries(buf: Buffer): Map<string, { method: number; start: number; size: number }> {
  let eocd = buf.length - 22;
  while (eocd >= 0 && buf.readUInt32LE(eocd) !== 0x06054b50) eocd--;
  if (eocd < 0) throw new Error("ZIP inválido");
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const out = new Map<string, { method: number; start: number; size: number }>();
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error("ZIP inválido");
    const nameLen = buf.readUInt16LE(p + 28);
    const local = buf.readUInt32LE(p + 42);
    out.set(buf.toString("latin1", p + 46, p + 46 + nameLen), {
      method: buf.readUInt16LE(p + 10),
      size: buf.readUInt32LE(p + 20),
      start: local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28),
    });
    p += 46 + nameLen + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
  }
  return out;
}

/** Chama `onRow` com um leitor por nome de coluna. Os CSVs da CVM são latin1, separados por ";" e sem aspas. */
export async function eachCsvRow(
  buf: Buffer,
  name: string,
  onRow: (col: (name: string) => string) => void
): Promise<void> {
  const entry = zipEntries(buf).get(name);
  if (!entry) throw new Error(`${name} não está no ZIP`);
  const raw = Readable.from([buf.subarray(entry.start, entry.start + entry.size)]);
  const input = entry.method === 0 ? raw : raw.pipe(createInflateRaw());
  input.setEncoding("latin1");
  let index: Map<string, number> | null = null;
  let cells: string[] = [];
  const col = (n: string) => cells[index!.get(n) ?? -1] ?? "";
  for await (const line of readline.createInterface({ input, crlfDelay: Infinity })) {
    cells = line.split(";");
    if (!index) index = new Map(cells.map((c, i) => [c, i]));
    else onRow(col);
  }
}
