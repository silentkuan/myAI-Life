// Look-back of the stock portfolio over a past period (a day, a month, a year or a custom range), from stored
// daily closes. Per stock: price change, and the money made in the period =
//   value at the end − value just before the start − bought in the period + sold in the period + dividends received.
import { Currency, StockAction, StockTransaction } from '../types';
import { normalizeMarket } from './market';

export interface PriceSeries { currency: string; dates: string[]; closes: number[] }
export type LookbackMode = 'day' | 'month' | 'year' | 'custom';
export interface Period { start: string; end: string }

export interface LookbackRow {
  key: string;                 // MARKET:SYMBOL
  symbol: string;
  currency: Currency;
  startPrice: number | null;   // last close before the period
  startDate: string | null;
  endPrice: number | null;     // last close in the period
  endDate: string | null;
  priceChangePct: number | null;
  qtyStart: number;
  qtyEnd: number;
  bought: number;              // in the stock's currency
  sold: number;
  dividends: number;
  profit: number | null;       // in the stock's currency; null when a price is missing
  profitBase: number | null;
  returnPct: number | null;    // profit ÷ (value at start + bought)
  traded: boolean;             // the market had a close inside the period
}

export interface LookbackTotal {
  profitBase: number;
  returnPct: number | null;
  startValueBase: number;
  endValueBase: number;
  boughtBase: number;
  soldBase: number;
  dividendsBase: number;
  missing: string[];           // stocks held in the period without prices
}

const pad = (n: number) => String(n).padStart(2, '0');
export const isoDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const lastDayOfMonth = (y: number, m: number) => new Date(y, m + 1, 0).getDate();

export const stockKey = (tx: Pick<StockTransaction, 'symbol' | 'market'>) =>
  `${normalizeMarket(tx.market)}:${String(tx.symbol).trim().toUpperCase()}`;

/** The day / month / year that is `offset` steps back from the one containing `anchor` (YYYY-MM-DD). */
export function periodFor(mode: Exclude<LookbackMode, 'custom'>, anchor: string, offset: number): Period {
  const [y, m, d] = anchor.split('-').map(Number);
  if (mode === 'day') {
    const day = isoDate(new Date(y, m - 1, d - offset));
    return { start: day, end: day };
  }
  if (mode === 'month') {
    const first = new Date(y, m - 1 - offset, 1);
    const fy = first.getFullYear(), fm = first.getMonth();
    return { start: isoDate(first), end: `${fy}-${pad(fm + 1)}-${pad(lastDayOfMonth(fy, fm))}` };
  }
  return { start: `${y - offset}-01-01`, end: `${y - offset}-12-31` };
}

/** Index of the last date ≤ `date` (−1 if none). Dates are sorted ascending. */
function lastAtOrBefore(dates: string[], date: string): number {
  let lo = 0, hi = dates.length - 1, ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (dates[mid] <= date) { ans = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return ans;
}

/** Trading days with a close in the series of any stock, so day mode can step over weekends and holidays. */
export function tradingDays(series: Record<string, PriceSeries>, keys?: string[]): string[] {
  const set = new Set<string>();
  for (const [k, s] of Object.entries(series)) if (!keys || keys.includes(k)) s.dates.forEach(d => set.add(d));
  return [...set].sort();
}

export function computeLookback(
  txs: StockTransaction[],
  series: Record<string, PriceSeries>,
  period: Period,
  convert: (amount: number, from: Currency, to: Currency) => number,
  base: Currency,
  onlyKeys?: string[],          // filter; empty/undefined = every stock
): { rows: LookbackRow[]; total: LookbackTotal } {
  const byKey = new Map<string, StockTransaction[]>();
  for (const tx of txs) {
    if (tx._decryptionFailed || !tx.symbol) continue;
    const k = stockKey(tx);
    if (!byKey.has(k)) byKey.set(k, []);
    byKey.get(k)!.push(tx);
  }
  const keys = onlyKeys && onlyKeys.length ? onlyKeys : [...byKey.keys()];
  const rows: LookbackRow[] = [];
  const missing: string[] = [];

  for (const key of keys) {
    const list = byKey.get(key) ?? [];
    const symbol = key.split(':').slice(1).join(':');
    const currency = (list[0]?.currency ?? (series[key]?.currency as Currency)) || Currency.USD;
    let qtyStart = 0, qtyEnd = 0, bought = 0, sold = 0, dividends = 0;
    for (const tx of list) {
      const before = tx.date < period.start;
      const inside = !before && tx.date <= period.end;
      if (!before && !inside) continue;
      if (tx.action === StockAction.BUY) {
        if (before) qtyStart += tx.quantity;
        qtyEnd += tx.quantity;
        if (inside) bought += tx.totalAmount + (tx.fees || 0);
      } else if (tx.action === StockAction.SELL && !tx.excludeFromHoldings) {
        if (before) qtyStart -= tx.quantity;
        qtyEnd -= tx.quantity;
        if (inside) sold += tx.quantity * tx.pricePerShare - (tx.fees || 0) - (tx.tax || 0);
      } else if (tx.action === StockAction.DIVIDEND && inside) {
        dividends += tx.totalAmount;
      }
    }
    qtyStart = Math.max(0, qtyStart);
    qtyEnd = Math.max(0, qtyEnd);
    const involved = qtyStart > 0 || qtyEnd > 0 || bought > 0 || sold > 0 || dividends > 0;
    // With no filter, skip stocks that were not held at all in the period
    if (!involved && !(onlyKeys && onlyKeys.length)) continue;

    const s = series[key];
    const iStart = s ? lastAtOrBefore(s.dates, isoDate(new Date(Date.parse(`${period.start}T00:00:00`) - 86400_000))) : -1;
    const iEnd = s ? lastAtOrBefore(s.dates, period.end) : -1;
    const traded = !!s && iEnd >= 0 && s.dates[iEnd] >= period.start;
    // A stock listed during the period starts from its first close
    const iFrom = iStart >= 0 ? iStart : (traded ? s!.dates.findIndex(d => d >= period.start) : -1);
    const startPrice = iFrom >= 0 ? s!.closes[iFrom] : null;
    const endPrice = iEnd >= 0 ? s!.closes[iEnd] : null;

    let profit: number | null = null;
    if (endPrice !== null && (startPrice !== null || qtyStart === 0)) {
      profit = qtyEnd * endPrice - qtyStart * (startPrice ?? 0) - bought + sold + dividends;
    } else if (involved) {
      missing.push(symbol);
    }
    const startValue = qtyStart * (startPrice ?? 0);
    const invested = startValue + bought;
    rows.push({
      key, symbol, currency,
      startPrice, startDate: iFrom >= 0 ? s!.dates[iFrom] : null,
      endPrice, endDate: iEnd >= 0 ? s!.dates[iEnd] : null,
      priceChangePct: startPrice && endPrice !== null ? (endPrice / startPrice - 1) * 100 : null,
      qtyStart, qtyEnd, bought, sold, dividends,
      profit, profitBase: profit === null ? null : convert(profit, currency, base),
      returnPct: profit !== null && invested > 0 ? (profit / invested) * 100 : null,
      traded,
    });
  }

  const sum = (f: (r: LookbackRow) => number) => rows.reduce((acc, r) => acc + f(r), 0);
  const toBase = (r: LookbackRow, v: number) => convert(v, r.currency, base);
  const counted = rows.filter(r => r.profit !== null);
  const profitBase = counted.reduce((a, r) => a + r.profitBase!, 0);
  const startValueBase = counted.reduce((a, r) => a + toBase(r, r.qtyStart * (r.startPrice ?? 0)), 0);
  const boughtBase = counted.reduce((a, r) => a + toBase(r, r.bought), 0);
  const invested = startValueBase + boughtBase;
  return {
    rows: rows.sort((a, b) => Math.abs(b.profitBase ?? 0) - Math.abs(a.profitBase ?? 0) || a.symbol.localeCompare(b.symbol)),
    total: {
      profitBase,
      returnPct: invested > 0 ? (profitBase / invested) * 100 : null,
      startValueBase,
      endValueBase: counted.reduce((a, r) => a + toBase(r, r.qtyEnd * (r.endPrice ?? 0)), 0),
      boughtBase,
      soldBase: sum(r => (r.profit === null ? 0 : toBase(r, r.sold))),
      dividendsBase: sum(r => (r.profit === null ? 0 : toBase(r, r.dividends))),
      missing,
    },
  };
}
