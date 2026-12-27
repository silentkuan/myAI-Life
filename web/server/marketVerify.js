'use strict';

const http = require('http');

// Multi-source market data verification.
// Every price / dividend is fetched from 2-3 independent sources and only marked
// "confirmed" when they agree. When the user asks, the Claude checker (VERIFIER_SOCKET) adds
// an independent read that can confirm a single source or veto websites that agree on
// the wrong listing; otherwise single-source or conflicting results are "unconfirmed".

// Node 18+ global fetch (node-fetch v2 truncates some chunked Yahoo responses)

const PRICE_TOLERANCE = 0.005;   // 0.5% — sources within this band agree
// Claude often reads yesterday's close while websites show today's live price, so it is compared
// against every website price and Yahoo's previous close, with room for small differences.
// Only being far from all of them means a wrong listing (JHM once resolved to a 0.005 stock).
const CLAUDE_TOLERANCE = 0.05;
const DIVIDEND_TOLERANCE = 0.01; // 1% on per-share amount
const DIVIDEND_DATE_WINDOW_DAYS = 3;
const DIVIDEND_MAX_AGE_DAYS = 400;
const YAHOO_TIMEOUT_MS = 10000;
const VERIFIER_TIMEOUT_MS = 250000; // one Claude run is capped at 240s by the checker

// Unix socket of the host-side Claude checker (bind-mounted into this container)
const VERIFIER_SOCKET = process.env.VERIFIER_SOCKET || '';
const VERIFIER_TOKEN = process.env.VERIFIER_TOKEN || '';

// ─── Yahoo chart API (structured JSON incl. trade timestamp) ─────────────────

async function yahooChart(yahooSymbol, query) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), YAHOO_TIMEOUT_MS);
  try {
    const res = await fetch(
      `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSymbol)}?${query}`,
      { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: controller.signal }
    );
    if (!res.ok) return null;
    const data = await res.json();
    return data?.chart?.result?.[0] || null;
  } catch (_) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function priceFromYahooChart(yahooSymbol) {
  const r = await yahooChart(yahooSymbol, 'range=1d&interval=1d');
  const m = r?.meta;
  if (!m || !(m.regularMarketPrice > 0)) return null;
  return {
    price: m.regularMarketPrice,
    source: 'yahoo_chart',
    asOf: m.regularMarketTime ? new Date(m.regularMarketTime * 1000).toISOString() : null,
    previousClose: m.chartPreviousClose ?? m.previousClose ?? null,
    currency: m.currency,
    name: m.longName || m.shortName || '',
  };
}

async function dividendsFromYahooChart(yahooSymbol) {
  const r = await yahooChart(yahooSymbol, 'range=1y&interval=1d&events=div');
  const divs = Object.values(r?.events?.dividends || {})
    .map(d => ({ amount: d.amount, date: new Date(d.date * 1000).toISOString().slice(0, 10) }))
    .sort((a, b) => b.date.localeCompare(a.date));
  return divs.length ? { latest: divs[0], source: 'yahoo_chart' } : null;
}

// ─── Consensus helpers ───────────────────────────────────────────────────────

function relDiff(a, b) {
  return Math.abs(a - b) / Math.max(a, b);
}

// Pick the largest group of values that agree within tolerance
function priceConsensus(results) {
  let best = [];
  for (const anchor of results) {
    const group = results.filter(r => relDiff(r.price, anchor.price) <= PRICE_TOLERANCE);
    if (group.length > best.length) best = group;
  }
  return best;
}

function daysApart(a, b) {
  return Math.abs(new Date(a).getTime() - new Date(b).getTime()) / 86400000;
}

function dividendsAgree(a, b) {
  return relDiff(a.amount, b.amount) <= DIVIDEND_TOLERANCE && daysApart(a.date, b.date) <= DIVIDEND_DATE_WINDOW_DAYS;
}

// ─── Claude checker (host service, see claude-verifier/) ──────────────────────

// How long a Refresh / Check Dividends waits for Claude before going ahead with the websites alone
const CLAUDE_WAIT_MS = { prices: 120000, dividends: 200000, pullback: 270000 };

/**
 * Ask the Claude checker for a batch of stocks in one run.
 * Never throws: when the checker is missing, fails or takes longer than CLAUDE_WAIT_MS, `ok` is
 * false and `found` is empty, so callers carry on with the website prices exactly as without Claude.
 * @param {'prices'|'dividends'|'pullback'} kind
 * @param {{symbol:string, market?:string}[]} stocks
 * @returns {Promise<{ ok: boolean, found: Map<string, object>, error?: string }>}
 */
async function claudeLookup(kind, stocks) {
  const found = new Map();
  if (stocks.length === 0) return { ok: true, found };
  if (!VERIFIER_SOCKET || !VERIFIER_TOKEN) return { ok: false, found, error: 'not configured' };
  let timer;
  try {
    const data = await Promise.race([
      postToVerifier(`/${kind}`, { stocks }),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`no answer within ${CLAUDE_WAIT_MS[kind] / 1000}s`)), CLAUDE_WAIT_MS[kind]); }),
    ]);
    for (const r of data.results || []) found.set(String(r.symbol).toUpperCase(), r);
    return { ok: true, found };
  } catch (err) {
    console.warn(`[claude] ${kind} unavailable, using websites only: ${err.message}`);
    return { ok: false, found: new Map(), error: err.message };
  } finally {
    clearTimeout(timer);
  }
}

// Ask the Claude checker to read receipt / food photos ('expense') or trading screenshots ('trades').
// Throws when the checker is not configured or fails, so the route can report it.
async function claudeAnalyzeImages(kind, images, hint) {
  if (!VERIFIER_SOCKET || !VERIFIER_TOKEN) throw new Error('Claude checker is not configured');
  const data = await postToVerifier(`/${kind}`, { images, hint });
  return data.result;
}

// Inflation card: Claude reads the official CPI pages ('cpi') or groups food remarks that are the
// same dish ('items'). Throws when the checker is missing or fails; the routes report that.
async function claudeAsk(kind, body) {
  if (!VERIFIER_SOCKET || !VERIFIER_TOKEN) throw new Error('Claude checker is not configured');
  const data = await postToVerifier(`/${kind}`, body);
  return data.result;
}

function postToVerifier(urlPath, body) {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify(body);
    const req = http.request({
      socketPath: VERIFIER_SOCKET,
      path: urlPath,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payload),
        Authorization: `Bearer ${VERIFIER_TOKEN}`,
      },
      timeout: VERIFIER_TIMEOUT_MS,
    }, res => {
      let text = '';
      res.on('data', d => { text += d; });
      res.on('end', () => {
        if (res.statusCode !== 200) return reject(new Error(`HTTP ${res.statusCode}`));
        try { resolve(JSON.parse(text)); } catch (e) { reject(e); }
      });
    });
    req.on('timeout', () => req.destroy(new Error('timed out')));
    req.on('error', reject);
    req.end(payload);
  });
}

// ─── Price verification ──────────────────────────────────────────────────────

/**
 * @param {string} symbol      display symbol (e.g. JEPQ, TENAGA, 5347)
 * @param {string} yahooSymbol Yahoo ticker (e.g. JEPQ, 5347.KL)
 * @param {Array<() => Promise<{price:number, source:string}|null>>} scrapers secondary sources
 * @param {{price:number, url?:string}|null} [claude] Claude's independent read, when asked for
 */
async function verifyPrice(symbol, yahooSymbol, scrapers, claude = null) {
  const settled = await Promise.allSettled([priceFromYahooChart(yahooSymbol), ...scrapers.map(fn => fn())]);
  const results = settled
    .filter(s => s.status === 'fulfilled' && s.value && s.value.price > 0)
    .map(s => s.value);
  const yahoo = results.find(r => r.source === 'yahoo_chart');
  const asOf = yahoo?.asOf || null;
  const claudeOk = claude && claude.price > 0;
  const sources = results.map(r => ({ source: r.source, price: r.price }));
  if (claudeOk) sources.push({ source: 'claude', price: claude.price, url: claude.url });

  if (results.length === 0) {
    if (claudeOk) {
      return { symbol, price: claude.price, source: 'claude', status: 'unconfirmed', sources, asOf: claude.asOf || null, note: '网站都没查到，只有 Claude 查到' };
    }
    return { symbol, price: 0, status: 'not_found', sources, asOf, error: 'Price not found from any source' };
  }

  const agreeing = priceConsensus(results);
  const near = p => claudeOk && p > 0 && relDiff(p, claude.price) <= CLAUDE_TOLERANCE;
  const claudeAgrees = r => near(r.price) || near(r.previousClose);
  const claudeFitsAny = results.some(claudeAgrees);

  if (agreeing.length >= 2) {
    const chosen = agreeing.find(r => r.source === 'yahoo_chart') || agreeing[0];
    // Websites can agree on the wrong listing (JHM once resolved to another company) — Claude gets a veto
    if (claudeOk && !claudeFitsAny) {
      return {
        symbol, price: chosen.price, source: chosen.source, status: 'unconfirmed', sources, asOf, disputed: true,
        note: `Claude 查到 ${claude.price}，跟网站的 ${chosen.price} 差很多，请确认`,
      };
    }
    return { symbol, price: chosen.price, source: chosen.source, status: 'confirmed', sources, asOf };
  }

  // A single website, or websites that disagree — Claude can settle it by matching one of them
  const backed = claudeOk ? results.find(claudeAgrees) : null;
  if (backed) {
    return { symbol, price: backed.price, source: backed.source, status: 'confirmed', sources, asOf: backed.asOf || asOf };
  }

  // Unconfirmed: the best guess still gets applied (a fresh single-source price beats a stale one),
  // except when Claude says every website is far off — then `disputed` asks the user to check
  const fallback = yahoo || results[0];
  if (claudeOk) {
    return {
      symbol, price: fallback.price, source: fallback.source, status: 'unconfirmed', sources, asOf, disputed: true,
      note: `Claude 查到 ${claude.price}，跟网站的价格差很多，请确认`,
    };
  }
  const note = results.length === 1 ? '只有一个来源查到价格' : '各来源价格不一致';
  return { symbol, price: fallback.price, source: fallback.source, status: 'unconfirmed', sources, asOf, note };
}

// ─── Dividend verification ───────────────────────────────────────────────────

/**
 * @param {Array<() => Promise<{amount:number, date:string, source:string}|null>>} scrapers secondary sources
 * @param {{amount:number, exDate:string, payDate?:string, url?:string}|null} [claude] Claude's read, when asked for
 */
async function verifyDividend(symbol, yahooSymbol, taxRate, scrapers, claude = null) {
  const settled = await Promise.allSettled([
    dividendsFromYahooChart(yahooSymbol).then(r => r && { ...r.latest, source: r.source }),
    ...scrapers.map(fn => fn()),
  ]);
  // Some pages list a stock's last-ever dividend even if it was years ago — only the past ~13 months count
  const cutoff = new Date(Date.now() - DIVIDEND_MAX_AGE_DAYS * 86400000).toISOString().slice(0, 10);
  const results = settled
    .filter(s => s.status === 'fulfilled' && s.value && s.value.amount > 0 && s.value.date && s.value.date >= cutoff)
    .map(s => s.value);
  if (claude && claude.amount > 0 && claude.exDate && claude.exDate >= cutoff) {
    results.push({ source: 'claude', amount: claude.amount, date: claude.exDate, url: claude.url });
  }
  if (results.length === 0) return null;

  const sources = results.map(r => ({ source: r.source, amount: r.amount, date: r.date, ...(r.url ? { url: r.url } : {}) }));
  // Use the most recent ex-date reported by any source as the candidate
  const latest = [...results].sort((a, b) => b.date.localeCompare(a.date))[0];
  const agreeing = results.filter(r => dividendsAgree(r, latest));
  // Only Claude reports the payment date; keep it when it is talking about the same dividend
  const payDate = claude?.payDate && claude.exDate && daysApart(claude.exDate, latest.date) <= DIVIDEND_DATE_WINDOW_DAYS
    ? claude.payDate : undefined;
  const base = { symbol, taxRate, sources, ...(payDate ? { payDate } : {}) };

  if (agreeing.length >= 2) {
    // Sources often round differently (0.567 vs 0.56687) — keep the most precise figure
    const decimals = n => (String(n).split('.')[1] || '').length;
    const precise = agreeing.reduce((a, b) => (decimals(b.amount) > decimals(a.amount) ? b : a));
    return { ...base, amount: precise.amount, date: latest.date, status: 'confirmed' };
  }

  return {
    ...base, amount: latest.amount, date: latest.date, status: 'unconfirmed',
    note: results.length === 1 ? '只有一个来源查到股息' : '各来源股息不一致',
  };
}

module.exports = { verifyPrice, verifyDividend, claudeLookup, claudeAnalyzeImages, claudeAsk };
