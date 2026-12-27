/** O que muda quando o terminal roda sem servidor próprio (expo.app). */
export type Platform = {
  exportBackup: () => string;
  /** Substitui os dados deste navegador; lança erro se o arquivo não for um backup válido. */
  importBackup: (text: string) => void;
  /** Existe chave de IA configurada no site? */
  aiAvailable: () => Promise<boolean>;
  getCode: () => string;
  setCode: (code: string) => void;
  /** Quando os balanços, fatos relevantes e juros foram gerados. */
  dataUpdatedAt: () => Promise<number>;
};
