export type SymbolDef = { symbol: string; name: string; group: string };

const g = (group: string, rows: Array<[string, string]>): SymbolDef[] =>
  rows.map(([symbol, name]) => ({ symbol, name, group }));

/** Símbolos no padrão do Yahoo Finance. Qualquer outro ticker pode ser consultado sob demanda. */
export const UNIVERSE: SymbolDef[] = [
  ...g("Índices", [
    ["^BVSP", "Ibovespa"], ["^GSPC", "S&P 500"], ["^IXIC", "Nasdaq Composite"], ["^DJI", "Dow Jones"],
    ["^STOXX50E", "Euro Stoxx 50"], ["^FTSE", "FTSE 100"], ["^N225", "Nikkei 225"], ["^HSI", "Hang Seng"],
    ["OSEBX.OL", "Oslo Børs"], ["^VIX", "VIX"],
  ]),
  ...g("Juros e câmbio", [
    ["^TNX", "Treasury 10 anos (%)"], ["^TYX", "Treasury 30 anos (%)"], ["USDBRL=X", "Dólar / Real"],
    ["EURBRL=X", "Euro / Real"], ["EURUSD=X", "Euro / Dólar"], ["GBPUSD=X", "Libra / Dólar"],
    ["USDJPY=X", "Dólar / Iene"], ["DX-Y.NYB", "Índice Dólar (DXY)"],
  ]),
  ...g("Commodities", [
    ["BZ=F", "Petróleo Brent"], ["CL=F", "Petróleo WTI"], ["GC=F", "Ouro"], ["SI=F", "Prata"],
    ["HG=F", "Cobre"], ["ZC=F", "Milho CBOT"], ["ZS=F", "Soja CBOT"], ["ZM=F", "Farelo de soja CBOT"],
    ["KC=F", "Café"], ["SB=F", "Açúcar"], ["LE=F", "Boi gordo CME"],
  ]),
  ...g("Cripto", [["BTC-USD", "Bitcoin"], ["ETH-USD", "Ethereum"]]),
  ...g("Ações B3", [
    ["PETR4.SA", "Petrobras PN"], ["VALE3.SA", "Vale"], ["ITUB4.SA", "Itaú Unibanco PN"],
    ["BBDC4.SA", "Bradesco PN"], ["BBAS3.SA", "Banco do Brasil"], ["BPAC11.SA", "BTG Pactual"],
    ["B3SA3.SA", "B3"], ["WEGE3.SA", "WEG"], ["ABEV3.SA", "Ambev"], ["SUZB3.SA", "Suzano"],
    ["GGBR4.SA", "Gerdau PN"], ["RENT3.SA", "Localiza"], ["RADL3.SA", "RD Saúde"], ["LREN3.SA", "Lojas Renner"],
    ["PRIO3.SA", "PRIO"], ["EQTL3.SA", "Equatorial"], ["SBSP3.SA", "Sabesp"], ["VIVT3.SA", "Vivo"],
    ["TOTS3.SA", "TOTVS"], ["BBSE3.SA", "BB Seguridade"],
  ]),
  ...g("Agro e proteína", [
    ["JBSS32.SA", "JBS (BDR)"], ["MBRF3.SA", "MBRF (Marfrig + BRF)"], ["BEEF3.SA", "Minerva"],
    ["SLCE3.SA", "SLC Agrícola"], ["AGRO3.SA", "BrasilAgro"], ["SMTO3.SA", "São Martinho"],
    ["RAIL3.SA", "Rumo"], ["ADM", "Archer-Daniels-Midland"], ["BG", "Bunge"], ["TSN", "Tyson Foods"],
    ["DE", "Deere"], ["CTVA", "Corteva"], ["MOS", "Mosaic"],
  ]),
  ...g("Aquicultura", [
    ["MOWI.OL", "Mowi"], ["SALM.OL", "SalMar"], ["LSG.OL", "Lerøy Seafood"], ["BAKKA.OL", "Bakkafrost"],
    ["GSF.OL", "Grieg Seafood"],
  ]),
  ...g("Ações EUA", [
    ["AAPL", "Apple"], ["MSFT", "Microsoft"], ["NVDA", "NVIDIA"], ["AMZN", "Amazon"], ["GOOGL", "Alphabet"],
    ["META", "Meta"], ["TSLA", "Tesla"], ["AVGO", "Broadcom"], ["BRK-B", "Berkshire Hathaway"],
    ["JPM", "JPMorgan"], ["V", "Visa"], ["LLY", "Eli Lilly"], ["WMT", "Walmart"], ["COST", "Costco"],
    ["CVX", "Chevron"], ["BLK", "BlackRock"], ["GS", "Goldman Sachs"], ["MELI", "MercadoLibre"], ["NU", "Nubank"],
  ]),
  ...g("ETFs", [
    ["SPY", "S&P 500 (SPY)"], ["QQQ", "Nasdaq 100 (QQQ)"], ["EWZ", "Brasil (EWZ)"], ["TLT", "Treasuries 20+ (TLT)"],
    ["BOVA11.SA", "Ibovespa (BOVA11)"], ["IVVB11.SA", "S&P 500 em reais (IVVB11)"],
  ]),
];

/** CIKs conferidos um a um em data.sec.gov (ticker bate com o cadastro da SEC). */
export const SEC_CIKS: Record<string, number> = {
  AAPL: 320193, MSFT: 789019, NVDA: 1045810, AMZN: 1018724, GOOGL: 1652044, META: 1326801, TSLA: 1318605,
  "BRK-B": 1067983, JPM: 19617, V: 1403161, MA: 1141391, JNJ: 200406, WMT: 104169, CVX: 93410, PG: 80424,
  KO: 21344, PEP: 77476, COST: 909832, UNH: 731766, HD: 354950, BAC: 70858, GS: 886982, MS: 895421, C: 831001,
  BLK: 2012383, DE: 315189, CAT: 18230, ADM: 7084, BG: 1996862, TSN: 100493, HRL: 48465, PPC: 802481,
  MOS: 1285785, CF: 1324404, CTVA: 1755672, NTR: 1725964, LMT: 936468, BA: 12927, DIS: 1744489, NFLX: 1065280,
  AMD: 2488, INTC: 50863, ORCL: 1341439, CRM: 1108524, AVGO: 1730168, LLY: 59478, PFE: 78003, MRK: 310158,
  ABBV: 1551152, T: 732717, VZ: 732712, JBS: 1791942, PBR: 1119639, VALE: 917851, NU: 1691493, MELI: 1099590,
  FCX: 831259,
};

/** "petr4" -> "PETR4.SA"; demais símbolos ficam como estão. */
export function normalizeSymbol(input: string): string {
  const s = input.trim().toUpperCase();
  return /^[A-Z][A-Z0-9]{3}\d{1,2}$/.test(s) ? `${s}.SA` : s;
}
