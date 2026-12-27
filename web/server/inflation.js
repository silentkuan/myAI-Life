'use strict';

// Official price data for the "my inflation vs my investments" card:
// - Singapore CPI by category (SingStat Table Builder, table M213751, 2024 = 100, monthly)
// - Malaysia CPI by division (DOSM open data, cpi_headline, monthly)
// - Daily FX history (Frankfurter / ECB reference rates), so old trades convert at their own day's rate
// Only fixed public hosts are contacted; nothing user-specific is sent.

const CPI_CACHE_MS = 12 * 60 * 60 * 1000;
const FX_CACHE_MS = 12 * 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 20000;
const MONTHS_KEPT = 40; // enough for a year-on-year rate of the last two years plus slack

// SingStat series used to price each spending category (see src/utils/inflation.ts)
const SG_SERIES = {
  '1': 'All Items',
  '1.01': 'Food (groceries)',
  '1.02': 'Clothing & Footwear',
  '1.03.1.1': 'Actual Rentals For Housing',
  '1.03.2': 'Utilities & Other Fuels',
  '1.05': 'Health',
  '1.05.5': 'Health Insurance',
  '1.06': 'Transport',
  '1.06.2': 'Land Transport Services',
  '1.07.3.2': 'Mobile Communication Services',
  '1.08': 'Recreation, Sport & Culture',
  '1.08.4': 'Recreational Services',
  '1.09': 'Education',
  '1.10': 'Miscellaneous Goods & Services',
  '1.11': 'Food & Beverage Serving Services',
  '1.11.2': 'Fast Food Restaurants',
  '1.11.3': 'Hawker Centres, Food Courts & Coffee Shops',
};

const MONTH_NUM = { Jan: '01', Feb: '02', Mar: '03', Apr: '04', May: '05', Jun: '06', Jul: '07', Aug: '08', Sep: '09', Oct: '10', Nov: '11', Dec: '12' };

async function getJson(url) {
  // Node's built-in fetch (node-fetch v2 fails on this host's chunked responses)
  const res = await globalThis.fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0 (myAI-Life inflation card)', Accept: 'application/json' },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${new URL(url).host}`);
  return res.json();
}

function keepRecent(points) {
  const keys = Object.keys(points).sort().slice(-MONTHS_KEPT);
  return Object.fromEntries(keys.map(k => [k, points[k]]));
}

async function fetchSingaporeCpi() {
  const out = {};
  await Promise.all(Object.entries(SG_SERIES).map(async ([code, label]) => {
    const url = `https://tablebuilder.singstat.gov.sg/api/table/tabledata/M213751?seriesNoORrowNo=${encodeURIComponent(code)}&limit=2000`;
    const data = await getJson(url);
    const row = (data?.Data?.row || []).find(r => r.seriesNo === code);
    if (!row) return;
    const points = {};
    for (const c of row.columns || []) {
      const [y, m] = String(c.key).split(' ');
      const v = parseFloat(c.value);
      if (MONTH_NUM[m] && v > 0) points[`${y}-${MONTH_NUM[m]}`] = v;
    }
    out[code] = { label, points: keepRecent(points) };
  }));
  if (!out['1']) throw new Error('SingStat returned no headline series');
  return out;
}

async function fetchMalaysiaCpi() {
  const since = new Date();
  since.setUTCMonth(since.getUTCMonth() - MONTHS_KEPT);
  const start = `${since.toISOString().slice(0, 7)}-01`;
  const data = await getJson(`https://api.data.gov.my/data-catalogue?id=cpi_headline&date_start=${start}@date`);
  const out = {};
  for (const r of Array.isArray(data) ? data : []) {
    const month = String(r.date || '').slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(month) || !(r.index > 0)) continue;
    const code = String(r.division);
    (out[code] ??= { label: code === 'overall' ? 'All Items' : `Division ${code}`, points: {} }).points[month] = r.index;
  }
  if (!out.overall) throw new Error('DOSM returned no headline series');
  return out;
}

let cpiCache = null; // { sg, my, fetchedAt }
let cpiInflight = null;

async function getCpi() {
  if (cpiCache && Date.now() - cpiCache.fetchedAt < CPI_CACHE_MS) return cpiCache;
  if (!cpiInflight) {
    cpiInflight = (async () => {
      const [sg, my] = await Promise.allSettled([fetchSingaporeCpi(), fetchMalaysiaCpi()]);
      if (sg.status === 'rejected') console.warn('[cpi] SingStat failed:', sg.reason?.message);
      if (my.status === 'rejected') console.warn('[cpi] DOSM failed:', my.reason?.message);
      const next = {
        sg: sg.status === 'fulfilled' ? sg.value : cpiCache?.sg ?? null,
        my: my.status === 'fulfilled' ? my.value : cpiCache?.my ?? null,
        fetchedAt: Date.now(),
        stale: sg.status === 'rejected' || my.status === 'rejected',
      };
      if (!next.sg && !next.my) throw new Error('No CPI source answered');
      cpiCache = next;
      return next;
    })().finally(() => { cpiInflight = null; });
  }
  return cpiInflight;
}

// Daily USD-based rates since `start` (weekends carry the last weekday's rate on the client)
const fxCache = new Map(); // start -> { at, value }

async function getFxHistory(start) {
  const hit = fxCache.get(start);
  if (hit && Date.now() - hit.at < FX_CACHE_MS) return hit.value;
  const data = await getJson(`https://api.frankfurter.dev/v1/${start}..?base=USD&symbols=SGD,MYR`);
  const rates = {};
  for (const [day, r] of Object.entries(data?.rates || {})) {
    if (r?.SGD > 0 && r?.MYR > 0) rates[day] = { SGD: r.SGD, MYR: r.MYR };
  }
  if (Object.keys(rates).length === 0) throw new Error('Frankfurter returned no rates');
  const value = { base: 'USD', source: 'frankfurter (ECB)', rates };
  fxCache.set(start, { at: Date.now(), value });
  if (fxCache.size > 20) fxCache.delete(fxCache.keys().next().value);
  return value;
}

module.exports = { getCpi, getFxHistory };
