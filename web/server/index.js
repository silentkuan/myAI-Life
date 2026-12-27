'use strict';

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const fetch = require('node-fetch');
const cheerio = require('cheerio');
const path = require('path');
const { verifyPrice, verifyDividend, claudeLookup, claudeAnalyzeImages, claudeAsk } = require('./marketVerify');
const { getCpi, getFxHistory } = require('./inflation');
const { requireAuth } = require('./auth');
const { requireMember, requireClaude, canUseClaude } = require('./access');
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const app = express();
const PORT = process.env.SERVER_PORT || 3001;
const SCRAPE_TIMEOUT_MS = 15000;

// Requests pass two proxies: host nginx (TLS) -> frontend container nginx -> here.
// Trust exactly those two hops so rate limits count per real client and a forged X-Forwarded-For is ignored.
app.set('trust proxy', 2);

// Security middleware
app.use(helmet());

// CORS
app.use(cors({
  origin: process.env.ALLOWED_ORIGIN || 'http://localhost:8080',
  methods: ['GET', 'POST', 'PUT'],
  allowedHeaders: ['Content-Type', 'Authorization'],
}));

// Rate limiting
const aiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests, please try again later.' },
});

const marketLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests, please try again later.' },
});

// Every API route except the health check needs a signed-in Firebase user.
// The limiter runs first so bad tokens cannot be tried without bound.
const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 240,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests, please try again later.' },
});

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: Date.now() });
});

app.use('/api', apiLimiter, requireAuth, requireMember);
// Everything under /api/ai is Claude
app.use('/api/ai', requireClaude);

// Parsed after auth so anonymous callers cannot make the server buffer large bodies
app.use(express.json({ limit: '12mb' }));

// ─── Scraping helper ──────────────────────────────────────────────────────────

// Allowlist of hosts that the scraper is permitted to contact (SSRF prevention)
const ALLOWED_SCRAPE_HOSTS = new Set([
  'stockanalysis.com',
  'finance.yahoo.com',
  'www.klsescreener.com',
  'wise.com',
  'www.investing.com',
  'www.marketwatch.com',
  'klse.i3investor.com',
]);

async function scrapeFetch(url) {
  // Validate the URL host against the allowlist before making any network request
  let parsedUrl;
  try {
    parsedUrl = new URL(url);
  } catch {
    throw new Error(`Invalid scrape URL: ${url}`);
  }
  if (!ALLOWED_SCRAPE_HOSTS.has(parsedUrl.hostname)) {
    throw new Error(`Scraping not permitted for host: ${parsedUrl.hostname}`);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SCRAPE_TIMEOUT_MS);
  try {
    const res = await fetch(parsedUrl.toString(), {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.5',
        'Cache-Control': 'no-cache',
        'Referer': 'https://www.google.com/',
      },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) throw new Error(`HTTP ${res.status} from ${parsedUrl.hostname}`);
    return await res.text();
  } catch (err) {
    clearTimeout(timer);
    throw err;
  }
}

function parsePrice(text) {
  if (!text) return 0;
  const cleaned = text.replace(/[,$\s]/g, '').replace(/[^0-9.]/g, '');
  const num = parseFloat(cleaned);
  return isNaN(num) || num <= 0 ? 0 : num;
}

// ─── Market price scrapers ────────────────────────────────────────────────────

async function priceFromStockAnalysis(sym) {
  for (const path of [`stocks/${sym}`, `etf/${sym}`]) {
    try {
      const html = await scrapeFetch(`https://stockanalysis.com/${path}/`);
      const $ = cheerio.load(html);
      // Primary selectors
      for (const sel of ['[data-test="stock-price"]', '.text-4xl', '.text-3xl', '[class*="bigPrice"]', '[class*="price"]']) {
        const price = parsePrice($(sel).first().text());
        if (price > 0) return { price, source: `stockanalysis/${path}` };
      }
      // og:description fallback: "Price: $189.50"
      const desc = $('meta[property="og:description"]').attr('content') || '';
      const m = desc.match(/\$?([\d,]+\.\d+)/);
      if (m) {
        const price = parseFloat(m[1].replace(/,/g, ''));
        if (price > 0) return { price, source: `stockanalysis/${path}/og` };
      }
    } catch (_) { /* try next */ }
  }
  return null;
}

// Nasdaq's public quote API: real-time for NASDAQ/NYSE stocks and ETFs. The asset class has
// to match, so try stocks first, then ETFs. (stockanalysis.com started answering 403 in Nov 2026.)
async function priceFromNasdaq(sym) {
  for (const assetClass of ['stocks', 'etf']) {
    try {
      const res = await fetch(`https://api.nasdaq.com/api/quote/${encodeURIComponent(sym)}/info?assetclass=${assetClass}`, {
        headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' },
        signal: AbortSignal.timeout(SCRAPE_TIMEOUT_MS),
      });
      if (!res.ok) continue;
      const data = await res.json();
      const primary = data?.data?.primaryData;
      const price = parsePrice(primary?.lastSalePrice);
      if (data?.status?.rCode === 200 && price > 0) return { price, source: `nasdaq/${assetClass}` };
    } catch (_) { /* try next */ }
  }
  return null;
}

async function priceFromYahoo(symbol) {
  try {
    const html = await scrapeFetch(`https://finance.yahoo.com/quote/${symbol}/`);
    const $ = cheerio.load(html);
    // fin-streamer element
    const val = $('fin-streamer[data-field="regularMarketPrice"]').first().attr('value')
      || $('fin-streamer[data-field="regularMarketPrice"]').first().text();
    const price = parsePrice(val);
    if (price > 0) return { price, source: 'yahoo_finance' };
    // Try script JSON blobs
    let found = 0;
    $('script').each((_, el) => {
      if (found > 0) return;
      const src = $(el).html() || '';
      const m = src.match(/"regularMarketPrice"\s*:\s*\{[^}]*"raw"\s*:\s*([\d.]+)/);
      if (m) found = parseFloat(m[1]);
    });
    if (found > 0) return { price: found, source: 'yahoo_finance_json' };
  } catch (_) {}
  return null;
}

async function priceFromKLSE(code) {
  try {
    const html = await scrapeFetch(`https://www.klsescreener.com/v2/stocks/view/${code}`);
    const $ = cheerio.load(html);
    // Main quote: <span id="price" data-value="13.000">
    const quoted = parsePrice($('#price').first().attr('data-value') || $('#price').first().text());
    if (quoted > 0) return { price: quoted, source: 'klsescreener' };
    for (const sel of ['.stock-price', 'span[itemprop="price"]', '[class*="last"]', '[class*="price"]']) {
      const price = parsePrice($(sel).first().text());
      if (price > 0) return { price, source: 'klsescreener' };
    }
    // Scan leaf text nodes for "RM X.XX" pattern
    let found = 0;
    $('*').each((_, el) => {
      if (found > 0) return;
      if ($(el).children().length > 0) return;
      const t = $(el).text().trim();
      const m = t.match(/^RM\s*([\d.]+)$/i);
      if (m) found = parseFloat(m[1]);
    });
    if (found > 0) return { price: found, source: 'klsescreener_text' };
  } catch (_) {}
  return null;
}


async function priceFromI3(symbol, code) {
  try {
    const html = await scrapeFetch(`https://klse.i3investor.com/web/stock/overview/${code}`);
    const $ = cheerio.load(html);
    const price = parsePrice($('div.content-main div:contains("Last Price")').first().parent().text().match(/Last Price\s*([0-9.]+)/)?.[1]);
    if (price > 0) return { price, source: 'i3investor' };
    // Fallback: scan for Last Price pattern
    const bodyText = typeof html === 'string' ? html : '';
    const match = bodyText.match(/Last Price.{3,100}?([0-9]+\.[0-9]+)/s);
    if (match) {
      const p = parseFloat(match[1]);
      if (p > 0) return { price: p, source: 'i3investor_regex' };
    }
  } catch (_) {}
  return null;
}


// ─── AI: photo analysis by Claude ─────────────────────────────────────────────

const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const MAX_AI_IMAGES = 6;

// Accepts [{ mediaType, data }] with plain base64 data; anything else is dropped
function validImages(images) {
  if (!Array.isArray(images)) return [];
  return images
    .slice(0, MAX_AI_IMAGES)
    .filter(img => img && IMAGE_TYPES.has(img.mediaType) && typeof img.data === 'string' && /^[A-Za-z0-9+/]+={0,2}$/.test(img.data))
    .map(img => ({ mediaType: img.mediaType, data: img.data }));
}

function imageRoute(kind) {
  return async (req, res) => {
    const images = validImages(req.body?.images);
    if (images.length === 0) return res.status(400).json({ error: 'No usable image in request.' });
    const hint = typeof req.body?.hint === 'string' ? req.body.hint.slice(0, 300) : '';
    try {
      const result = await claudeAnalyzeImages(kind, images, hint);
      return res.json(result);
    } catch (err) {
      console.error(`[ai/${kind}] failed:`, err.message);
      return res.status(502).json({ error: 'Image analysis is unavailable. Please try again.' });
    }
  };
}

// Receipt or food photo -> one expense record
app.post('/api/ai/expense', aiLimiter, imageRoute('expense'));
// Trading-app screenshots -> list of stock transactions
app.post('/api/ai/trades', aiLimiter, imageRoute('trades'));

// ─── Market: symbol resolution ────────────────────────────────────────────────

// Only allow safe stock-ticker characters: letters, digits, and exchange suffixes
const SYMBOL_RE = /^[A-Z0-9]{1,10}(\.(KL|SI|HK))?$/;
const MARKET_RE = /^(US|MY|SG|HK|BURSA)$/;
// Older records sometimes carry the exchange instead of the market (VTI was saved as "NASDAQ"),
// which the check above used to reject, so the stock was never refreshed
const MARKET_ALIASES = {
  NASDAQ: 'US', NYSE: 'US', AMEX: 'US', NYSEARCA: 'US', ARCA: 'US', BATS: 'US', CBOE: 'US', NYSEAMERICAN: 'US',
  KLSE: 'MY', BURSA: 'MY', MYX: 'MY',
  SGX: 'SG',
  HKEX: 'HK', HKG: 'HK',
};
const normalizeMarket = m => {
  const upper = String(m || '').toUpperCase().replace(/[\s_-]/g, '');
  return MARKET_ALIASES[upper] || upper;
};

// MY stock code lookup (used when symbol name isn't a 4-digit code)
const MY_STOCK_CODES = {
  'tenaga': '5347', 'maybank': '1155', 'cimb': '1023', 'publicbank': '1295', 'pbk': '1295',
  'pbbank': '1295', 'rhb': '1066', 'hongleong': '1024', 'hlbank': '1024',
  'ambank': '1015', 'affin': '5185', 'topglov': '7113', 'hartalega': '5168',
  'harta': '5168', 'klk': '2445', 'sime': '4197', 'gamuda': '5398',
  'sunreit': '5176', 'sunway': '5211', 'jhm': '0127', 'supermax': '7106',
  'maxis': '6012', 'digi': '6947', 'celcom': '5099', 'tm': '4863',
  'genm': '4715', 'genting': '3182', 'airasia': '5099', 'capitala': '5099',
  'mrcb': '1651', 'westports': '5246', 'dialog': '7277', 'petdag': '5681',
  'petgas': '6033', 'nestle': '4707', 'dutchlady': '3026', 'f&n': '3689',
  'panasonic': '3719', 'heineken': '3255', 'carlsberg': '2836',
  'q&s': '7052', 'vitrox': '0097', 'frontkn': '0128', 'inari': '0166',
  'jcbnature': '0140', 'kossan': '7153', 'rubberex': '7803'
};

// Bursa REITs — distributions to individuals carry 10% withholding tax
const MY_REIT_CODES = new Set(['5176', '5227', '5212', '5106', '5109', '5116', '5180', '5235', '5123', '5111', '5130', '5280', '5269', '5121', '5110']);

// Find a Bursa stock code from a name like "TENAGA": hardcoded map first, then klsescreener search
async function findMYStockCode(symUpper) {
  const lower = symUpper.toLowerCase();
  if (/^\d{4}$/.test(lower)) return lower;
  if (MY_STOCK_CODES[lower]) return MY_STOCK_CODES[lower];
  try {
    const searchHtml = await scrapeFetch(`https://www.klsescreener.com/v2/stocks/search?keyword=${lower}`);
    const codeMatch = searchHtml.match(/view\/(\d{4})"/);
    if (codeMatch) return codeMatch[1];
  } catch (_) {}
  try {
    const searchHtml2 = await scrapeFetch(`https://www.klsescreener.com/v2/search?q=${lower}`);
    // Only stock links count — a bare /\d{4}/ also matches the page's "w3.org/1999/xhtml"
    const codeMatch2 = searchHtml2.match(/stocks\/view\/(\d{4})\b/);
    if (codeMatch2) return codeMatch2[1];
  } catch (_) {}
  return null;
}

/**
 * Resolve a user symbol into the identifiers each data source needs.
 * `market` comes from the client when known (US / MY / SG); otherwise it is inferred.
 */
async function resolveSymbol(symbol, market) {
  const upper = symbol.toUpperCase();
  const clean = upper.replace(/\.(KL|SI|HK)$/, '');
  const m = (market || '').toUpperCase();
  const isMY = m === 'MY' || m === 'BURSA' || upper.endsWith('.KL') || /^\d{4}$/.test(upper);
  if (isMY) {
    const code = await findMYStockCode(clean);
    return { kind: 'MY', clean, code, yahooSymbol: `${code || clean}.KL` };
  }
  if (m === 'SG' || upper.endsWith('.SI')) return { kind: 'SG', clean, yahooSymbol: `${clean}.SI` };
  if (upper.endsWith('.HK')) return { kind: 'HK', clean, yahooSymbol: upper };
  return { kind: m === 'US' ? 'US' : 'UNKNOWN', clean, yahooSymbol: clean };
}

function priceScrapers(resolved) {
  const { kind, clean, code, yahooSymbol } = resolved;
  if (kind === 'MY') {
    return code ? [() => priceFromKLSE(code), () => priceFromI3(clean, code)] : [];
  }
  if (kind === 'SG' || kind === 'HK') return [() => priceFromYahoo(yahooSymbol)];
  return [() => priceFromNasdaq(clean), () => priceFromStockAnalysis(clean.toLowerCase())];
}

// Validate a client-supplied position list (also keeps scraper URLs safe from SSRF)
function validMarketPositions(positions) {
  if (!Array.isArray(positions)) return [];
  const seen = new Set();
  const out = [];
  for (const p of positions) {
    if (!p || typeof p.symbol !== 'string') continue;
    const symbol = p.symbol.toUpperCase().trim();
    const market = p.market ? normalizeMarket(p.market) : '';
    if (!SYMBOL_RE.test(symbol) || (market && !MARKET_RE.test(market)) || seen.has(symbol)) continue;
    seen.add(symbol);
    out.push({ symbol, market });
    if (out.length >= 50) break;
  }
  return out;
}

// ─── Market: symbol search ────────────────────────────────────────────────────

// Yahoo exchange codes for the three markets the app supports
const SEARCH_EXCHANGES = {
  KLS: 'MY',
  SES: 'SG',
  NMS: 'US', NGM: 'US', NCM: 'US', NYQ: 'US', ASE: 'US', PCX: 'US', BTS: 'US',
};
const SEARCH_QUERY_RE = /^[\p{L}\p{N} .&'-]{2,30}$/u;

// Symbol suggestions for the add-transaction form, straight from Yahoo's lookup (no AI involved)
app.get('/api/market/search', marketLimiter, async (req, res) => {
  const q = String(req.query.q || '').trim();
  if (!SEARCH_QUERY_RE.test(q)) return res.json([]);
  try {
    const upstream = await globalThis.fetch(
      `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=15&newsCount=0`,
      { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(8000) }
    );
    if (!upstream.ok) return res.json([]);
    const data = await upstream.json();
    const results = (Array.isArray(data?.quotes) ? data.quotes : [])
      .filter(item => SEARCH_EXCHANGES[item.exchange] && ['EQUITY', 'ETF'].includes(item.quoteType) && SYMBOL_RE.test(String(item.symbol)))
      .slice(0, 8)
      .map(item => ({
        symbol: item.symbol,
        name: String(item.longname || item.shortname || item.symbol).slice(0, 80),
        market: SEARCH_EXCHANGES[item.exchange],
      }));
    return res.json(results);
  } catch (err) {
    console.warn('[market/search] failed:', err.message);
    return res.json([]);
  }
});

// ─── Market: verified stock price ─────────────────────────────────────────────

app.get('/api/market/price/:symbol', marketLimiter, async (req, res) => {
  const symbol = decodeURIComponent(req.params.symbol).toUpperCase().trim();
  const market = normalizeMarket(req.query.market);

  if (!SYMBOL_RE.test(symbol) || (market && !MARKET_RE.test(market))) {
    return res.status(400).json({ symbol, price: 0, error: 'Invalid symbol format' });
  }

  try {
    let resolved = await resolveSymbol(symbol, market);
    let result = await verifyPrice(symbol, resolved.yahooSymbol, priceScrapers(resolved));

    // No market given and nothing found as a US ticker — it may be a Bursa name like "TENAGA"
    if (result.status === 'not_found' && resolved.kind === 'UNKNOWN') {
      resolved = await resolveSymbol(symbol, 'MY');
      if (resolved.code) result = await verifyPrice(symbol, resolved.yahooSymbol, priceScrapers(resolved));
    }

    console.log(`[market/price] ${symbol} = ${result.price} (${result.status}; ${result.sources.map(s => `${s.source}:${s.price}`).join(', ')})`);
    return res.json(result);
  } catch (err) {
    console.error(`[market/price] ${symbol} error:`, err.message);
    return res.json({ symbol, price: 0, status: 'not_found', sources: [], error: err.message });
  }
});

// Batch prices with Claude as an extra source — used by the Refresh Price button.
// The Claude run (~30s) starts first and the websites are scraped while it works.
app.post('/api/market/prices', marketLimiter, async (req, res) => {
  const positions = validMarketPositions(req.body?.positions);
  if (positions.length === 0) return res.json([]);

  const withClaude = canUseClaude(req);
  const claudePromise = withClaude ? claudeLookup('prices', positions) : Promise.resolve({ ok: false, found: new Map() });
  const resolvedList = await Promise.all(positions.map(p => resolveSymbol(p.symbol, p.market)));

  const results = await Promise.all(positions.map(async (p, i) => {
    try {
      let resolved = resolvedList[i];
      const claude = (await claudePromise).found.get(p.symbol) || null;
      let result = await verifyPrice(p.symbol, resolved.yahooSymbol, priceScrapers(resolved), claude);
      if (result.status === 'not_found' && resolved.kind === 'UNKNOWN') {
        resolved = await resolveSymbol(p.symbol, 'MY');
        if (resolved.code) result = await verifyPrice(p.symbol, resolved.yahooSymbol, priceScrapers(resolved), claude);
      }
      console.log(`[market/prices] ${p.symbol} = ${result.price} (${result.status}; ${result.sources.map(s => `${s.source}:${s.price}`).join(', ')})`);
      return result;
    } catch (err) {
      console.error(`[market/prices] ${p.symbol} error:`, err.message);
      return { symbol: p.symbol, price: 0, status: 'not_found', sources: [], error: err.message };
    }
  }));
  // Tells the app whether Claude actually took part, so it never claims a check that didn't happen
  res.set('X-Claude-Status', !withClaude ? 'skipped' : (await claudePromise).ok ? 'ok' : 'unavailable');
  return res.json(results);
});

// ─── Market: verified dividend data ───────────────────────────────────────────

const MONTHS = { jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06', jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12' };

// Parse "Oct 1, 2026" / "27 Aug 2026" / "2026-10-01" into YYYY-MM-DD
function parseLooseDate(text) {
  const t = (text || '').trim();
  let m = t.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = t.match(/([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})/);
  if (m && MONTHS[m[1].toLowerCase()]) return `${m[3]}-${MONTHS[m[1].toLowerCase()]}-${m[2].padStart(2, '0')}`;
  m = t.match(/(\d{1,2})\s+([A-Za-z]{3})[a-z]*,?\s+(\d{4})/);
  if (m && MONTHS[m[2].toLowerCase()]) return `${m[3]}-${MONTHS[m[2].toLowerCase()]}-${m[1].padStart(2, '0')}`;
  return '';
}

async function dividendFromStockAnalysis(clean) {
  for (const p of [`stocks/${clean}`, `etf/${clean}`]) {
    try {
      const html = await scrapeFetch(`https://stockanalysis.com/${p}/dividend/`);
      const $ = cheerio.load(html);
      const cells = $('table tbody tr').first().find('td');
      const date = parseLooseDate(cells.eq(0).text());
      const amount = parseFloat(cells.eq(1).text().replace(/[^0-9.]/g, ''));
      if (date && amount > 0) return { amount, date, source: 'stockanalysis' };
    } catch (_) {}
  }
  return null;
}

async function dividendFromKLSE(code) {
  try {
    const html = await scrapeFetch(`https://www.klsescreener.com/v2/stocks/view/${code}`);
    const $ = cheerio.load(html);
    let found = null;
    $('table').each((_, table) => {
      if (found) return;
      const headers = $(table).find('tr').first().find('th,td').map((__, el) => $(el).text().trim().toLowerCase()).get();
      const exIdx = headers.findIndex(h => h.startsWith('ex date'));
      const amtIdx = headers.indexOf('amount');
      if (exIdx < 0 || amtIdx < 0) return;
      $(table).find('tr').each((__, row) => {
        if (found) return;
        const cells = $(row).find('td');
        if (cells.length <= Math.max(exIdx, amtIdx)) return;
        const date = parseLooseDate(cells.eq(exIdx).text());
        const amount = parseFloat(cells.eq(amtIdx).text().replace(/[^0-9.]/g, ''));
        // Only past ex-dates count as "received"; upcoming ones are skipped
        if (date && amount > 0 && date <= new Date().toISOString().slice(0, 10)) found = { amount, date, source: 'klsescreener' };
      });
    });
    return found;
  } catch (_) {
    return null;
  }
}

// Claude's read of the latest close and 52-week closing high — the investment plan's "check with Claude" button.
// The websites' numbers are already on the page (from the daily check), so only Claude is asked here.
app.post('/api/market/pullback', marketLimiter, requireClaude, async (req, res) => {
  const positions = validMarketPositions(req.body?.positions);
  if (positions.length === 0) return res.json({ ok: true, results: [] });
  const claude = await claudeLookup('pullback', positions);
  console.log(`[market/pullback] ${positions.map(p => p.symbol).join(',')}: ${claude.ok ? `${claude.found.size} found` : `unavailable (${claude.error})`}`);
  res.json({ ok: claude.ok, error: claude.error, results: [...claude.found.values()] });
});

app.post('/api/market/dividends', marketLimiter, async (req, res) => {
  const validPositions = validMarketPositions(req.body?.positions);
  if (validPositions.length === 0) return res.json([]);
  // Claude is only asked when the user clicks Check Dividends (useClaude: true)
  const claudePromise = req.body?.useClaude && canUseClaude(req) ? claudeLookup('dividends', validPositions) : Promise.resolve({ ok: true, found: new Map(), skipped: true });

  async function checkOne(p) {
    const symbol = p.symbol;
    const resolved = await resolveSymbol(symbol, p.market);
    let scrapers = [];
    let taxRate = 0;
    if (resolved.kind === 'MY') {
      if (resolved.code) scrapers = [() => dividendFromKLSE(resolved.code)];
      taxRate = resolved.code && MY_REIT_CODES.has(resolved.code) ? 0.10 : 0;
    } else if (resolved.kind === 'US' || resolved.kind === 'UNKNOWN') {
      scrapers = [() => dividendFromStockAnalysis(resolved.clean.toLowerCase())];
      taxRate = 0.30;
    }
    const claude = (await claudePromise).found.get(symbol) || null;
    return verifyDividend(symbol, resolved.yahooSymbol, taxRate, scrapers, claude);
  }

  const results = await Promise.allSettled(validPositions.map(checkOne));
  const dividends = results
    .filter(r => r.status === 'fulfilled' && r.value !== null)
    .map(r => r.value);

  dividends.forEach(d => console.log(`[market/dividends] ${d.symbol} ${d.amount} ex ${d.date} (${d.status})`));
  const claude = await claudePromise;
  res.set('X-Claude-Status', claude.skipped ? 'skipped' : claude.ok ? 'ok' : 'unavailable');
  return res.json(dividends);
});

// ─── Market: live exchange rates ──────────────────────────────────────────────

// Only allow standard 3-letter ISO currency codes
const CURRENCY_RE = /^[A-Z]{3}$/;

// Rates are cached per base for 10 minutes so reloads and currency switches stay fast
// without hammering the sources.
const RATE_CACHE_MS = 10 * 60 * 1000;
const rateCache = new Map(); // base -> { rates, source, asOf, fetchedAt }

async function ratesFromWise(base, targets) {
  const rates = {};
  await Promise.allSettled(targets.map(async (target) => {
    if (target === base) { rates[target] = 1; return; }
    const html = await scrapeFetch(
      `https://wise.com/gb/currency-converter/${base.toLowerCase()}-to-${target.toLowerCase()}-rate`
    );
    const $ = cheerio.load(html);
    let rate = 0;
    // Wise rate elements
    for (const sel of ['[class*="rate"]', '[class*="Rate"]', '.cc__body--rate', 'h3']) {
      const text = $(sel).first().text().trim();
      const m = text.match(/1\s+\w+\s*=\s*([\d.]+)/);
      if (m) { rate = parseFloat(m[1]); break; }
    }
    // Broad text search
    if (rate === 0) {
      const body = $('body').text();
      const m = body.match(/1\s+[A-Z]{3}\s*=\s*([\d.]+)\s+[A-Z]{3}/);
      if (m) rate = parseFloat(m[1]);
    }
    if (rate > 0) rates[target] = rate;
  }));
  return rates;
}

// Free daily reference rates, used when Wise scraping fails
async function ratesFromOpenErApi(base, targets) {
  // Node's built-in fetch: node-fetch v2 fails on this host's chunked responses ("Premature close")
  const res = await globalThis.fetch(`https://open.er-api.com/v6/latest/${base}`, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) return {};
  const data = await res.json();
  if (data.result !== 'success') return {};
  const rates = {};
  targets.forEach(t => { if (typeof data.rates?.[t] === 'number') rates[t] = data.rates[t]; });
  return rates;
}

async function getRates(base, targets) {
  const cached = rateCache.get(base);
  if (cached && Date.now() - cached.fetchedAt < RATE_CACHE_MS && targets.every(t => cached.rates[t] !== undefined)) {
    return cached;
  }
  const wanted = targets.filter(t => t !== base);
  let rates = {}, source = 'wise';
  try { rates = await ratesFromWise(base, wanted); } catch (e) { console.warn('[rates] wise failed:', e.message); }
  if (!wanted.every(t => rates[t] > 0)) {
    try {
      const backup = await ratesFromOpenErApi(base, wanted);
      if (wanted.every(t => (rates[t] ?? backup[t]) > 0)) {
        source = Object.keys(rates).length ? 'wise+open.er-api' : 'open.er-api';
        rates = { ...backup, ...rates };
      }
    } catch (e) { console.warn('[rates] open.er-api failed:', e.message); }
  }
  rates[base] = 1;
  const complete = targets.every(t => rates[t] > 0);
  if (!complete) console.warn(`[rates] incomplete for ${base}:`, JSON.stringify(rates));
  if (!complete) return cached ? { ...cached, stale: true } : null;
  const entry = { rates, source, asOf: new Date().toISOString(), fetchedAt: Date.now() };
  rateCache.set(base, entry);
  return entry;
}

app.get('/api/market/rates/:base', marketLimiter, async (req, res) => {
  const base = req.params.base.toUpperCase();

  if (!CURRENCY_RE.test(base)) {
    return res.status(400).json({ error: 'Invalid base currency code' });
  }

  const targets = (req.query.targets || 'USD,SGD,MYR').toString()
    .split(',')
    .map(t => t.trim().toUpperCase())
    .filter(t => CURRENCY_RE.test(t));

  const result = await getRates(base, targets);

  // ?meta=1 returns { rates, source, asOf, stale } and a 503 when no live rate is available,
  // so the client keeps its last good rates instead of storing made-up ones.
  if (req.query.meta === '1') {
    if (!result) return res.status(503).json({ error: 'Exchange rates unavailable' });
    return res.json({ rates: result.rates, source: result.source, asOf: result.asOf, stale: !!result.stale });
  }

  // Legacy shape: flat rates, missing ones filled with fallback
  const fallback = { USD: 0.22, SGD: 0.30, MYR: 1.00 };
  const rates = {};
  targets.forEach(t => {
    rates[t] = result?.rates[t] ?? (fallback[t] !== undefined ? fallback[t] : 1);
  });
  return res.json(rates);
});

// ─── Inflation card ───────────────────────────────────────────────────────────

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_RE = /^\d{4}-\d{2}$/;

app.get('/api/market/cpi', marketLimiter, async (_req, res) => {
  try {
    res.json(await getCpi());
  } catch (e) {
    console.warn('[cpi] unavailable:', e.message);
    res.status(503).json({ error: 'CPI data unavailable' });
  }
});

app.get('/api/market/fx-history', marketLimiter, async (req, res) => {
  const start = String(req.query.start || '');
  if (!DAY_RE.test(start) || start < '2000-01-01') return res.status(400).json({ error: 'Invalid start date' });
  try {
    res.json(await getFxHistory(start));
  } catch (e) {
    console.warn('[fx-history] unavailable:', e.message);
    res.status(503).json({ error: 'FX history unavailable' });
  }
});

// Claude reads the latest headline inflation from the statistics offices' own pages, so the
// client can compare it with what it computed from the APIs
app.post('/api/market/cpi/check', aiLimiter, requireClaude, async (_req, res) => {
  try {
    const result = await claudeAsk('cpi', {});
    const clean = side => (side && MONTH_RE.test(String(side.month)) && Number.isFinite(side.yoy)
      ? { month: side.month, yoy: side.yoy, url: String(side.url || '').slice(0, 300) } : null);
    res.json({ sg: clean(result?.sg), my: clean(result?.my) });
  } catch (e) {
    console.warn('[cpi check] Claude unavailable:', e.message);
    res.status(502).json({ error: 'Claude unavailable' });
  }
});

// Claude groups the user's food remarks into comparable items (same dish, same portion)
app.post('/api/ai/items', aiLimiter, async (req, res) => {
  const remarks = Array.isArray(req.body?.remarks)
    ? [...new Set(req.body.remarks.map(r => String(r || '').replace(/[\r\n<>]+/g, ' ').trim().slice(0, 120)).filter(Boolean))].slice(0, 300)
    : [];
  if (remarks.length === 0) return res.json({ items: [] });
  try {
    const result = await claudeAsk('items', { remarks });
    const items = (Array.isArray(result?.items) ? result.items : [])
      .filter(i => remarks.includes(i?.remark) && typeof i?.item === 'string' && i.item.trim())
      .map(i => ({ remark: i.remark, item: i.item.trim().slice(0, 60), comparable: i.comparable !== false }));
    res.json({ items });
  } catch (e) {
    console.warn('[items] Claude unavailable:', e.message);
    res.status(502).json({ error: 'Claude unavailable' });
  }
});

// ─── Start ────────────────────────────────────────────────────────────────────

// Bind to 0.0.0.0 so the frontend Docker container can reach this service
// via the internal Docker network (127.0.0.1 would only allow same-container access)
app.listen(PORT, '0.0.0.0', () => {
  console.log(`[server] AI + market data API running on port ${PORT}`);
});
