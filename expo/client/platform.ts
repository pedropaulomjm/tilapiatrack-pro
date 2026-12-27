import type { Platform } from "@/lib/platform";
import { exportStore, importStore } from "./wealthDb";

const CODE = "terminal:codigo-ia";
export const getCode = () => localStorage.getItem(CODE) ?? "";
const json = async (url: string) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
};

export const platform: Platform = {
  exportBackup: exportStore,
  importBackup: importStore,
  aiAvailable: async () => (await json("/api/status")).ai === true,
  getCode,
  setCode: code => (code ? localStorage.setItem(CODE, code) : localStorage.removeItem(CODE)),
  dataUpdatedAt: async () => (await json("/data/meta.json")).generatedAt,
};
