import { StockMarket } from '../types';

// Older records sometimes carry the exchange (e.g. "NASDAQ") instead of the market.
// Same mapping as MARKET_ALIASES in server/index.js.
const MARKET_ALIASES: Record<string, StockMarket> = {
  NASDAQ: StockMarket.US, NYSE: StockMarket.US, AMEX: StockMarket.US, NYSEARCA: StockMarket.US, ARCA: StockMarket.US,
  BATS: StockMarket.US, CBOE: StockMarket.US, NYSEAMERICAN: StockMarket.US,
  KLSE: StockMarket.MY, BURSA: StockMarket.MY, MYX: StockMarket.MY,
  SGX: StockMarket.SG,
};

export const normalizeMarket = (market: string): StockMarket => {
  const key = String(market || '').toUpperCase().replace(/[\s_-]/g, '');
  return MARKET_ALIASES[key] ?? (key as StockMarket);
};
