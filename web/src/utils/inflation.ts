// Personal inflation and the investment return it is compared with.
//
// Personal inflation = the user's own spending mix (weights) × how prices moved for each part of it:
// - bills that repeat (rent, phone, subscriptions): the user's own price change
// - food items bought again and again for a long enough time (grouped by Claude): own price change
// - everything else: the official CPI of that category (SingStat for SGD spending, DOSM for MYR)
// Spending that is not consumption (instalments, loans, money to family, business) is left out.
//
// Investment return = XIRR in SGD over every recorded buy, sell and dividend, each converted at the
// exchange rate of its own day, with today's holdings as the final value.

import { Currency, StockAction, TransactionType } from '../types';
import type { CpiData, CpiSeries, FxHistory, InflationItemMap, StockPosition, StockTransaction, Transaction } from '../types';

// ── Months ──────────────────────────────────────────────────────────────────

export const monthOf = (d: string) => d.slice(0, 7);
export function addMonths(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number);
  const t = y * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
}
const daysBetween = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 86400000;

// ── Official CPI ────────────────────────────────────────────────────────────

/** Year-on-year change of an index at its latest month that has a value 12 months earlier */
export function yoy(series: CpiSeries | undefined, upTo?: string): { rate: number; month: string } | null {
  if (!series) return null;
  const months = Object.keys(series.points).sort().reverse();
  for (const m of months) {
    if (upTo && m > upTo) continue;
    const prev = series.points[addMonths(m, -12)];
    if (prev > 0) return { rate: series.points[m] / prev - 1, month: m };
  }
  return null;
}

// Which official series prices each spending category (SingStat series no. / DOSM division)
const CATEGORY_CPI: Record<string, { sg: string; my: string }> = {
  food: { sg: '1.11', my: '11' }, 餐饮: { sg: '1.11', my: '11' },
  grocery: { sg: '1.01', my: '01' },
  housing: { sg: '1.03.1.1', my: '04' },
  utilities: { sg: '1.03.2', my: '04' },
  transport: { sg: '1.06.2', my: '07' }, 交通: { sg: '1.06.2', my: '07' },
  'mobile bill': { sg: '1.07.3.2', my: '08' },
  entertainment: { sg: '1.08', my: '09' },
  workout: { sg: '1.08.4', my: '09' }, sports: { sg: '1.08.4', my: '09' }, sport: { sg: '1.08.4', my: '09' },
  health: { sg: '1.05', my: '06' },
  insurance: { sg: '1.05.5', my: '12' },
  education: { sg: '1.09', my: '10' },
  shopping: { sg: '1.10', my: '13' },
  clothing: { sg: '1.02', my: '03' },
};
const DEFAULT_CPI = { sg: '1', my: 'overall' };

// Not consumption: instalments and loan repayments, money given to others, business costs
const EXCLUDED_CATEGORIES = new Set(['credit card bill', 'family', 'py family', 'friend', 'gift', 'business', 'salary', 'investment', 'transfer', 'tax']);
const LOAN_RE = /ptptn|loan|贷款|分期|installment|instalment/i;

const catKey = (c: string) => c.trim().toLowerCase();
export const isConsumption = (tx: Transaction) =>
  tx.type === TransactionType.EXPENSE && !EXCLUDED_CATEGORIES.has(catKey(tx.category)) && !LOAN_RE.test(tx.remark || '') && tx.amount > 0;

function officialRate(cpi: CpiData | null, category: string, currency: Currency): { rate: number; label: string; month: string } | null {
  const map = CATEGORY_CPI[catKey(category)] ?? DEFAULT_CPI;
  if (currency === Currency.MYR) {
    const s = cpi?.my?.[map.my] ?? cpi?.my?.overall;
    const r = yoy(s);
    if (r) return { ...r, label: `DOSM ${s === cpi?.my?.overall ? 'overall' : s?.label}` };
  }
  const s = cpi?.sg?.[map.sg] ?? cpi?.sg?.['1'];
  const r = yoy(s);
  return r ? { ...r, label: `SingStat ${s?.label}` } : null;
}

// ── Personal inflation ──────────────────────────────────────────────────────

export interface TrackedItem {
  item: string;
  purchases: number;
  firstDate: string;
  lastDate: string;
  firstPrice: number;          // median of the first three comparable purchases
  lastPrice: number;           // median of the last three
  currency: Currency;
  change: number;              // lastPrice / firstPrice − 1
  annualRate: number | null;   // only when the span is long enough to count as a yearly rate
}

export interface CategoryInflation {
  category: string;
  spend: number;               // in the display currency over the 12 months
  weight: number;
  rate: number;
  ownShare: number;            // share of this category priced from the user's own purchases
  sources: string[];
}

export interface PersonalInflation {
  rate: number;
  from: string;                // first month of the 12-month window
  to: string;                  // last month
  totalSpend: number;
  ownShare: number;
  categories: CategoryInflation[];
  recurring: { label: string; category: string; first: number; last: number; currency: Currency; annualRate: number }[];
  items: TrackedItem[];
  officialSg: { rate: number; month: string } | null;
  officialMy: { rate: number; month: string } | null;
  officialMix: number | null;  // official headline rates weighted by how much the user spends in each currency
  decomposition: { change: number; price: number; lifestyle: number; firstHalf: string; secondHalf: string } | null;
  thinMonths: string[];
  excludedSpend: number;
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

const MIN_ITEM_SPAN_DAYS = 180;  // shorter than this a price change is not a yearly rate
const MIN_RECURRING_MONTHS = 6;

/** Food purchases grouped into comparable items (Claude's grouping when available, else the exact remark) */
export function trackItems(txs: Transaction[], itemMap: InflationItemMap | null): TrackedItem[] {
  const groups = new Map<string, Transaction[]>();
  for (const tx of txs) {
    if (catKey(tx.category) !== 'food' && tx.category !== '餐饮') continue;
    const remark = (tx.remark || '').trim();
    if (!remark || tx.amount <= 0) continue;
    const mapped = itemMap?.items[remark];
    if (mapped && !mapped.comparable) continue;
    const key = `${(mapped?.item ?? remark).toLowerCase()}|${tx.currency}`;
    (groups.get(key) ?? groups.set(key, []).get(key)!).push(tx);
  }
  const out: TrackedItem[] = [];
  for (const [key, list] of groups) {
    if (list.length < 4) continue;
    list.sort((a, b) => a.date.localeCompare(b.date));
    const first = list.slice(0, 3), last = list.slice(-3);
    const firstPrice = median(first.map(t => t.amount)), lastPrice = median(last.map(t => t.amount));
    const span = daysBetween(first[1].date, last[1].date);
    if (span < 60 || firstPrice <= 0) continue;
    const change = lastPrice / firstPrice - 1;
    out.push({
      item: itemMap?.items[(list[0].remark || '').trim()]?.item ?? key.split('|')[0],
      purchases: list.length, firstDate: list[0].date, lastDate: list[list.length - 1].date,
      firstPrice, lastPrice, currency: list[0].currency, change,
      annualRate: span >= MIN_ITEM_SPAN_DAYS ? Math.pow(lastPrice / firstPrice, 365 / span) - 1 : null,
    });
  }
  return out.sort((a, b) => b.purchases - a.purchases);
}

export function personalInflation(opts: {
  transactions: Transaction[];
  cpi: CpiData | null;
  itemMap: InflationItemMap | null;
  toDisplay: (amount: number, currency: Currency) => number;
  today: string;               // YYYY-MM-DD
}): PersonalInflation | null {
  const { transactions, cpi, itemMap, toDisplay, today } = opts;
  const to = addMonths(monthOf(today), -1);
  const from = addMonths(to, -11);
  const inWindow = transactions.filter(t => !t._decryptionFailed && monthOf(t.date) >= from && monthOf(t.date) <= to);
  const spending = inWindow.filter(isConsumption);
  const excludedSpend = inWindow
    .filter(t => t.type === TransactionType.EXPENSE && !isConsumption(t))
    .reduce((s, t) => s + toDisplay(t.amount, t.currency), 0);
  if (spending.length === 0) return null;

  // Own price change of each repeating bill: latest amount vs about a year before
  const seriesRate = new Map<string, number>();
  const recurring: PersonalInflation['recurring'] = [];
  const bySeries = new Map<string, Transaction[]>();
  for (const t of transactions) if (t.recurrenceId && t.type === TransactionType.EXPENSE) (bySeries.get(t.recurrenceId) ?? bySeries.set(t.recurrenceId, []).get(t.recurrenceId)!).push(t);
  for (const [id, list] of bySeries) {
    const past = list.filter(t => t.date <= today).sort((a, b) => a.date.localeCompare(b.date));
    if (past.length < 2) continue;
    const last = past[past.length - 1];
    const yearAgo = addMonths(monthOf(last.date), -12);
    const base = past.find(t => monthOf(t.date) >= yearAgo) ?? past[0];
    const months = (Date.parse(last.date) - Date.parse(base.date)) / (86400000 * 30.44);
    if (months < MIN_RECURRING_MONTHS || base.amount <= 0) continue;
    const rate = Math.pow(last.amount / base.amount, 12 / months) - 1;
    seriesRate.set(id, rate);
    if (monthOf(last.date) >= from && isConsumption(last)) {
      recurring.push({ label: (last.remark || '').trim() || last.category, category: last.category, first: base.amount, last: last.amount, currency: last.currency, annualRate: rate });
    }
  }

  const items = trackItems(spending, itemMap);
  const itemRate = new Map(items.filter(i => i.annualRate !== null).map(i => [`${i.item.toLowerCase()}|${i.currency}`, i.annualRate!]));

  const cats = new Map<string, { spend: number; weighted: number; own: number; sources: Set<string> }>();
  let total = 0, weightedSum = 0, ownSpend = 0, sgdSpend = 0, myrSpend = 0;
  for (const t of spending) {
    const amt = toDisplay(t.amount, t.currency);
    let rate: number | null = null, source = '';
    if (t.recurrenceId && seriesRate.has(t.recurrenceId)) { rate = seriesRate.get(t.recurrenceId)!; source = 'own-bill'; }
    if (rate === null) {
      const remark = (t.remark || '').trim();
      const mapped = itemMap?.items[remark];
      const key = `${(mapped?.item ?? remark).toLowerCase()}|${t.currency}`;
      if ((!mapped || mapped.comparable) && itemRate.has(key)) { rate = itemRate.get(key)!; source = 'own-item'; }
    }
    if (rate === null) {
      const off = officialRate(cpi, t.category, t.currency);
      if (!off) continue; // no price data at all for this spending
      rate = off.rate; source = off.label;
    }
    const c = cats.get(t.category) ?? cats.set(t.category, { spend: 0, weighted: 0, own: 0, sources: new Set() }).get(t.category)!;
    c.spend += amt; c.weighted += amt * rate; c.sources.add(source);
    if (source.startsWith('own')) { c.own += amt; ownSpend += amt; }
    total += amt; weightedSum += amt * rate;
    if (t.currency === Currency.MYR) myrSpend += amt; else sgdSpend += amt;
  }
  if (total <= 0) return null;

  const officialSg = yoy(cpi?.sg?.['1']);
  const officialMy = yoy(cpi?.my?.overall);
  const officialMix = officialSg && officialMy
    ? (officialSg.rate * sgdSpend + officialMy.rate * myrSpend) / (sgdSpend + myrSpend)
    : officialSg?.rate ?? officialMy?.rate ?? null;

  // Spending change between the two halves of the window, split into prices and everything else
  const firstHalfEnd = addMonths(from, 5);
  const sumHalf = (a: string, b: string) => spending.filter(t => monthOf(t.date) >= a && monthOf(t.date) <= b).reduce((s, t) => s + toDisplay(t.amount, t.currency), 0);
  const h1 = sumHalf(from, firstHalfEnd), h2 = sumHalf(addMonths(firstHalfEnd, 1), to);
  const rate = weightedSum / total;
  const decomposition = h1 > 0 && h2 > 0 ? (() => {
    const change = h2 / h1 - 1;
    const price = Math.pow(1 + rate, 0.5) - 1;
    return { change, price, lifestyle: (1 + change) / (1 + price) - 1, firstHalf: `${from} – ${firstHalfEnd}`, secondHalf: `${addMonths(firstHalfEnd, 1)} – ${to}` };
  })() : null;

  // Months with far fewer records than usual probably have gaps
  const counts = new Map<string, number>();
  for (let m = from; m <= to; m = addMonths(m, 1)) counts.set(m, 0);
  for (const t of inWindow) if (t.type === TransactionType.EXPENSE) counts.set(monthOf(t.date), (counts.get(monthOf(t.date)) ?? 0) + 1);
  const typical = median([...counts.values()]);
  const thinMonths = [...counts].filter(([, n]) => n < typical * 0.35).map(([m]) => m);

  return {
    rate, from, to, totalSpend: total, ownShare: ownSpend / total,
    categories: [...cats].map(([category, c]) => ({
      category, spend: c.spend, weight: c.spend / total, rate: c.weighted / c.spend, ownShare: c.own / c.spend, sources: [...c.sources],
    })).sort((a, b) => b.spend - a.spend),
    recurring: recurring.sort((a, b) => b.last - a.last),
    items, officialSg, officialMy, officialMix, decomposition, thinMonths, excludedSpend,
  };
}

// ── Investment return (XIRR in SGD) ─────────────────────────────────────────

/** SGD per one unit of `currency` on `date` (the last published rate on or before it) */
export function fxToSgd(fx: FxHistory | null, currency: Currency, date: string, fallback: (c: Currency) => number): number {
  if (currency === Currency.SGD) return 1;
  if (fx) {
    const days = Object.keys(fx.rates);
    let d = date;
    for (let i = 0; i < 10 && !fx.rates[d]; i++) d = new Date(Date.parse(d) - 86400000).toISOString().slice(0, 10);
    const r = fx.rates[d] ?? fx.rates[days.sort()[0]];
    if (r) return currency === Currency.USD ? r.SGD : r.SGD / r.MYR;
  }
  return fallback(currency);
}

export function xirr(flows: { date: string; amount: number }[]): number | null {
  if (flows.length < 2 || !flows.some(f => f.amount < 0) || !flows.some(f => f.amount > 0)) return null;
  const t0 = flows[0].date;
  const npv = (r: number) => flows.reduce((s, f) => s + f.amount / Math.pow(1 + r, daysBetween(t0, f.date) / 365), 0);
  let lo = -0.99, hi = 10;
  if (npv(lo) * npv(hi) > 0) return null;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    if (npv(lo) * npv(mid) <= 0) hi = mid; else lo = mid;
  }
  return (lo + hi) / 2;
}

export interface InvestmentWarning { kind: 'same-day-buys' | 'dividend-gap' | 'sell-without-buy' | 'no-price' | 'short-history'; symbols: string[]; from?: string; to?: string; date?: string }

export interface InvestmentReturn {
  xirr: number | null;
  invested: number;            // SGD put in (buys incl. fees)
  value: number;               // SGD value of what is held today
  received: number;            // SGD from sells and dividends
  dividends: number;
  firstDate: string;
  years: number;
  warnings: InvestmentWarning[];
}

export function investmentReturn(opts: {
  stockTransactions: StockTransaction[];
  positions: StockPosition[];
  fx: FxHistory | null;
  nowToSgd: (c: Currency) => number;   // today's rate, for today's value and when history is missing
  today: string;
}): InvestmentReturn | null {
  const { stockTransactions, positions, fx, nowToSgd, today } = opts;
  const txs = stockTransactions.filter(t => !t._decryptionFailed && t.date <= today)
    .sort((a, b) => a.date.localeCompare(b.date) || (a.action === StockAction.BUY ? -1 : 1));
  if (txs.length === 0) return null;

  const flows: { date: string; amount: number }[] = [];
  const held = new Map<string, number>();
  const currencyOf = new Map<string, Currency>();
  const unmatchedSells = new Set<string>();
  let invested = 0, received = 0, dividends = 0;
  for (const t of txs) {
    const rate = fxToSgd(fx, t.currency, t.date, nowToSgd);
    currencyOf.set(t.symbol, t.currency);
    if (t.action === StockAction.BUY) {
      const out = (t.totalAmount + (t.fees ?? 0) + (t.tax ?? 0)) * rate;
      flows.push({ date: t.date, amount: -out });
      invested += out;
      held.set(t.symbol, (held.get(t.symbol) ?? 0) + t.quantity);
    } else if (t.action === StockAction.SELL) {
      if (t.excludeFromHoldings) continue; // record-only sell of shares bought before the records start
      const have = held.get(t.symbol) ?? 0;
      const counted = Math.min(have, t.quantity);
      if (counted < t.quantity - 1e-9) unmatchedSells.add(t.symbol);
      if (counted <= 0) continue;
      const cash = (t.totalAmount - (t.fees ?? 0) - (t.tax ?? 0)) * (counted / t.quantity) * rate;
      flows.push({ date: t.date, amount: cash });
      received += cash;
      held.set(t.symbol, have - counted);
    } else if (t.action === StockAction.DIVIDEND) {
      const cash = t.totalAmount * rate; // dividends are stored after withholding tax (totalAmount = payout − tax)
      if (cash <= 0) continue;
      flows.push({ date: t.date, amount: cash });
      received += cash; dividends += cash;
    }
  }

  const priceOf = new Map(positions.map(p => [p.symbol, p.currentPrice]));
  const noPrice: string[] = [];
  let value = 0;
  for (const [symbol, qty] of held) {
    if (qty <= 1e-9) continue;
    const price = priceOf.get(symbol) ?? 0;
    if (!(price > 0)) { noPrice.push(symbol); continue; }
    value += qty * price * nowToSgd(currencyOf.get(symbol) ?? Currency.USD);
  }
  if (value > 0) flows.push({ date: today, amount: value });

  // Data problems that move the result
  const warnings: InvestmentWarning[] = [];
  const buysByDate = new Map<string, Set<string>>();
  for (const t of txs) if (t.action === StockAction.BUY) (buysByDate.get(t.date) ?? buysByDate.set(t.date, new Set()).get(t.date)!).add(t.symbol);
  for (const [date, syms] of buysByDate) if (syms.size >= 3) warnings.push({ kind: 'same-day-buys', symbols: [...syms], date });
  const firstBuy = new Map<string, string>(), firstDiv = new Map<string, string>(), divCount = new Map<string, number>();
  for (const t of txs) {
    if (t.action === StockAction.BUY && !firstBuy.has(t.symbol)) firstBuy.set(t.symbol, t.date);
    if (t.action === StockAction.DIVIDEND) {
      if (!firstDiv.has(t.symbol)) firstDiv.set(t.symbol, t.date);
      divCount.set(t.symbol, (divCount.get(t.symbol) ?? 0) + 1);
    }
  }
  for (const [symbol, d] of firstDiv) {
    const b = firstBuy.get(symbol);
    if (b && (divCount.get(symbol) ?? 0) >= 3 && daysBetween(b, d) > 120) warnings.push({ kind: 'dividend-gap', symbols: [symbol], from: b, to: d });
  }
  if (unmatchedSells.size) warnings.push({ kind: 'sell-without-buy', symbols: [...unmatchedSells] });
  if (noPrice.length) warnings.push({ kind: 'no-price', symbols: noPrice });

  flows.sort((a, b) => a.date.localeCompare(b.date));
  const firstDate = flows[0]?.date ?? today;
  // Under a year, a yearly rate stretches a few months' move into a full year
  if (daysBetween(firstDate, today) < 365) warnings.unshift({ kind: 'short-history', symbols: [], date: firstDate });
  return { xirr: xirr(flows), invested, value, received, dividends, firstDate, years: daysBetween(firstDate, today) / 365, warnings };
}

/** Return after inflation: (1 + nominal) / (1 + inflation) − 1 */
export const realReturn = (nominal: number, inflation: number) => (1 + nominal) / (1 + inflation) - 1;
