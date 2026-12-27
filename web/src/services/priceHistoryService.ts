// Stored daily closes from the myAI-Life data API (filled from Yahoo once per stock, then kept up to date daily).
import { call } from './dbClient';
import type { PriceSeries } from '../utils/stockLookback';

export interface PriceHistory { series: Record<string, PriceSeries>; errors: Record<string, string>; latest: string | null }

let cache: { sig: string; at: number; data: PriceHistory } | null = null;
const FRESH_MS = 30 * 60_000;

/** symbols: unique { symbol, market }; from: first date needed (YYYY-MM-DD). */
export async function getPriceHistory(symbols: { symbol: string; market: string }[], from: string): Promise<PriceHistory> {
  const sig = `${from}|${symbols.map(s => `${s.market}:${s.symbol}`).sort().join(',')}`;
  if (cache && cache.sig === sig && Date.now() - cache.at < FRESH_MS) return cache.data;
  const data = await call<PriceHistory>('prices', { symbols, from });
  cache = { sig, at: Date.now(), data };
  return data;
}
