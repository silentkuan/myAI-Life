import { GemniExpenseAnalysis, GeminiStockAnalysis, PriceQuote, DividendQuote, CpiData, FxHistory } from "../types";
import { auth } from "../firebaseConfig";

// API base path — PR preview builds point this at the preview backend (VITE_API_BASE=/preview-api)
const API_BASE = (import.meta as unknown as { env: Record<string, string | undefined> }).env.VITE_API_BASE || '';

// Verified market lookups may escalate conflicts to Claude, which can take a while
const MARKET_TIMEOUT_MS = 180000;
// Requests that include a Claude check: backend waits up to ~250s, nginx 300s
const CLAUDE_TIMEOUT_MS = 290000;

// Photo analysis is one short Claude run; allow for a short queue
const IMAGE_TIMEOUT_MS = 150000;
// Longest image side sent to Claude — larger photos are scaled down in the browser first
const MAX_IMAGE_SIDE = 1568;
const SCALED_JPEG_QUALITY = 0.85;

// Simple logger — keeps error output without leaking sensitive data to users
const logger = {
  warn: (message: string) => {
    // Suppress verbose quota warnings in production
  },
  error: (context: string, error: unknown) => {
    console.error(`[AI CRITICAL ERROR] at ${context}:`, error);
  }
};

// Wrap a promise with a timeout so AI calls never hang indefinitely
function withTimeout<T>(promise: Promise<T>, ms: number, context: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Request timed out during ${context}. Please try again.`));
    }, ms);
    promise
      .then(value => { clearTimeout(timer); resolve(value); })
      .catch(reason => { clearTimeout(timer); reject(reason); });
  });
}

// Handle API errors: detect rate-limit (429) and return fallback so the UI never crashes
function handleApiError(e: unknown, context: string, fallback: unknown) {
  // Use optional chaining on the unknown error to avoid unsafe casts
  const status = (e as Record<string, unknown>)?.status;
  const message = typeof (e as Record<string, unknown>)?.message === 'string'
    ? (e as Record<string, unknown>).message as string
    : '';
  if (
    status === 429 ||
    message.includes('429') ||
    message.includes('RESOURCE_EXHAUSTED')
  ) {
    logger.warn(`Quota Exceeded during '${context}'. Using fallback data.`);
    return fallback;
  }
  logger.error(context, e);
  return fallback;
}

// Every backend route needs the signed-in user's Firebase ID token
async function authFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const token = await auth.currentUser?.getIdToken();
  if (!token) throw new Error('Not signed in');
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  return fetch(`${API_BASE}${path}`, { ...init, headers });
}

interface ImagePayload {
  mediaType: string;
  data: string; // base64 without the data-URL prefix
}

// Turn a data URL from the file picker into what the backend expects, scaling big photos down
// so uploads stay small and fast.
function prepareImage(dataUrl: string): Promise<ImagePayload | null> {
  return new Promise(resolve => {
    const match = dataUrl.match(/^data:(image\/[a-z+.-]+);base64,(.+)$/i);
    if (!match) return resolve(null);
    const original: ImagePayload = { mediaType: match[1].toLowerCase(), data: match[2] };
    const supported = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(original.mediaType);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(img.width, img.height));
      if (scale === 1 && supported) return resolve(original);
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      const ctx = canvas.getContext('2d');
      if (!ctx) return resolve(supported ? original : null);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const scaled = canvas.toDataURL('image/jpeg', SCALED_JPEG_QUALITY);
      resolve({ mediaType: 'image/jpeg', data: scaled.split(',')[1] });
    };
    // A format the browser cannot decode (e.g. HEIC on desktop) cannot be sent
    img.onerror = () => resolve(supported ? original : null);
    img.src = dataUrl;
  });
}

// Send photos to the backend, where Claude reads them and returns structured JSON
async function analyzeImages<T>(kind: 'expense' | 'trades', dataUrls: string[], hint: string | undefined, fallback: T): Promise<T> {
  try {
    const images = (await Promise.all(dataUrls.map(prepareImage))).filter((img): img is ImagePayload => img !== null);
    if (images.length === 0) return fallback;
    const res = await withTimeout(
      authFetch(`/api/ai/${kind}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ images, hint: hint || '' }),
      }),
      IMAGE_TIMEOUT_MS,
      `analyze ${kind}`
    );
    if (!res.ok) throw new Error(`Image analysis error: ${res.status}`);
    return await res.json() as T;
  } catch (e) {
    return handleApiError(e, `analyze ${kind}`, fallback) as T;
  }
}

// Receipt or food photos -> one expense (images are data URLs)
export const analyzeReceiptOrFood = (dataUrls: string[], remarkHint?: string): Promise<GemniExpenseAnalysis> =>
  analyzeImages<GemniExpenseAnalysis>('expense', dataUrls, remarkHint, {} as GemniExpenseAnalysis);

// Trading-app screenshots -> list of transactions (images are data URLs)
export const analyzeStockScreenshot = (dataUrls: string[], aiHint?: string): Promise<GeminiStockAnalysis> =>
  analyzeImages<GeminiStockAnalysis>('trades', dataUrls, aiHint, { transactions: [] });

// Fetch verified stock prices: the backend cross-checks 2-3 sources (Yahoo / stockanalysis / i3investor / klsescreener)
export const getLatestStockPrices = async (positions: { symbol: string, market?: string }[]): Promise<Record<string, PriceQuote>> => {
  if (positions.length === 0) return {};

  const fetchSingle = async ({ symbol, market }: { symbol: string, market?: string }): Promise<PriceQuote | null> => {
    try {
      const query = market ? `?market=${encodeURIComponent(market)}` : '';
      const res = await withTimeout(
        authFetch(`/api/market/price/${encodeURIComponent(symbol)}${query}`),
        MARKET_TIMEOUT_MS,
        `fetch price for ${symbol}`
      );
      if (!res.ok) return null;
      const data = await res.json() as PriceQuote;
      if (typeof data.price !== 'number' || data.price <= 0) return null;
      // An older backend sends no status — treat as unchecked rather than unconfirmed so the price still updates
      return { ...data, symbol, sources: data.sources || [] };
    } catch {
      return null;
    }
  };

  const results = await Promise.all(positions.map(fetchSingle));
  const prices: Record<string, PriceQuote> = {};
  results.forEach(q => { if (q) prices[q.symbol] = q; });
  return prices;
};

// Same as getLatestStockPrices but in one batch with Claude as an extra source (~30s).
// Websites that agree on a price Claude disputes come back unconfirmed.
// claudeOk is false when Claude didn't take part (failed, timed out, not set up): the quotes are then
// the plain website prices, the same as a refresh without Claude.
export const getStockPricesWithClaude = async (positions: { symbol: string, market?: string }[]): Promise<{ quotes: Record<string, PriceQuote>; claudeOk: boolean }> => {
  if (positions.length === 0) return { quotes: {}, claudeOk: true };
  try {
    const res = await withTimeout(
      authFetch(`/api/market/prices`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ positions }),
      }),
      CLAUDE_TIMEOUT_MS,
      'verify prices with Claude'
    );
    if (!res.ok) return { quotes: {}, claudeOk: false };
    const data = await res.json() as PriceQuote[];
    const prices: Record<string, PriceQuote> = {};
    (Array.isArray(data) ? data : []).forEach(q => {
      if (q && typeof q.price === 'number' && q.price > 0) prices[q.symbol] = { ...q, sources: q.sources || [] };
    });
    return { quotes: prices, claudeOk: res.headers.get('X-Claude-Status') === 'ok' };
  } catch {
    return { quotes: {}, claudeOk: false };
  }
};

// Claude's read of the latest close and 52-week closing high, for the investment plan's pullback watch.
// A Claude run can take a few minutes; null means Claude could not answer.
export interface ClaudePullbackResult { symbol: string; lastClose?: number; lastCloseDate?: string; high52?: number; url?: string }
export const getPullbackWithClaude = async (positions: { symbol: string, market?: string }[]): Promise<ClaudePullbackResult[] | null> => {
  if (positions.length === 0) return [];
  try {
    const res = await withTimeout(
      authFetch(`/api/market/pullback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ positions }),
      }),
      CLAUDE_TIMEOUT_MS,
      'check pullback with Claude'
    );
    if (!res.ok) return null;
    const data = await res.json() as { ok: boolean; results?: ClaudePullbackResult[] };
    return data.ok ? (data.results ?? []) : null;
  } catch {
    return null;
  }
};

// Fetch live exchange rates via backend web scraping (wise.com)
export const getExchangeRates = async (baseCurrency: string, targets: string[]): Promise<Record<string, number>> => {
  const fallback: Record<string, number> = { USD: 0.22, SGD: 0.30, MYR: 1.00 };
  try {
    const params = new URLSearchParams({ targets: targets.join(',') });
    const res = await withTimeout(
      authFetch(`/api/market/rates/${encodeURIComponent(baseCurrency)}?${params}`),
      15000,
      'fetch exchange rates'
    );
    if (!res.ok) return fallback;
    const data = await res.json() as Record<string, unknown>;
    const normalised: Record<string, number> = {};
    Object.entries(data).forEach(([k, v]) => {
      const code = k.toUpperCase();
      const num = typeof v === 'number' ? v : parseFloat(String(v));
      normalised[code] = isNaN(num) ? (fallback[code] ?? 1) : num;
    });
    return normalised;
  } catch (e) {
    return handleApiError(e, 'fetch exchange rates', fallback) as Record<string, number>;
  }
};

// Live exchange rates with their source and time. Returns null when no live rate is available,
// so callers keep the last good rates instead of storing the hard-coded fallback.
export interface LiveRates {
  rates: Record<string, number>;
  source: string;
  asOf: string;
  stale: boolean;
}

export const fetchLiveRates = async (baseCurrency: string, targets: string[]): Promise<LiveRates | null> => {
  try {
    const params = new URLSearchParams({ targets: [baseCurrency, ...targets].join(','), meta: '1' });
    const res = await withTimeout(
      authFetch(`/api/market/rates/${encodeURIComponent(baseCurrency)}?${params}`, { cache: 'no-store' }),
      15000,
      'fetch exchange rates'
    );
    if (!res.ok) return null;
    const data = await res.json() as Record<string, unknown>;
    // Older backends ignore meta=1 and return flat rates; treat those as live only if they differ from the fallback
    if (data && typeof data.rates === 'object' && data.rates) {
      return { rates: data.rates as Record<string, number>, source: String(data.source ?? ''), asOf: String(data.asOf ?? new Date().toISOString()), stale: !!data.stale };
    }
    const flat: Record<string, number> = {};
    Object.entries(data).forEach(([k, v]) => { const n = Number(v); if (n > 0) flat[k.toUpperCase()] = n; });
    const looksLikeFallback = flat.USD === 0.22 || flat.SGD === 0.30;
    return looksLikeFallback ? null : { rates: flat, source: 'wise', asOf: new Date().toISOString(), stale: false };
  } catch (e) {
    console.error('fetch exchange rates failed', e);
    return null;
  }
};

// Symbol suggestions from the backend's exchange lookup (no AI involved)
export const searchStockSymbols = async (query: string): Promise<{ symbol: string, name: string, market: string }[]> => {
  try {
    const res = await withTimeout(
      authFetch(`/api/market/search?q=${encodeURIComponent(query.trim())}`),
      15000,
      'search symbols'
    );
    if (!res.ok) return [];
    const data = await res.json() as { symbol: string, name: string, market: string }[];
    return Array.isArray(data) ? data : [];
  } catch (e) {
    return handleApiError(e, 'search symbols', []) as { symbol: string, name: string, market: string }[];
  }
};

// Fetch verified recent dividends: the backend cross-checks Yahoo with stockanalysis (US) / klsescreener (MY)
// useClaude: Claude reads the dividend independently too (slower, adds the payment date).
// If that request fails as a whole, the check runs again the original way, without Claude;
// claudeOk tells the caller whether Claude actually took part.
export const checkRecentDividends = async (
  positions: { symbol: string, market: string }[],
  useClaude = false,
): Promise<{ dividends: DividendQuote[]; claudeOk: boolean }> => {
  if (positions.length === 0) return { dividends: [], claudeOk: true };
  const withoutClaude = async () => ({ dividends: (await checkRecentDividends(positions, false)).dividends, claudeOk: false });
  try {
    const res = await withTimeout(
      authFetch(`/api/market/dividends`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ positions, useClaude }),
      }),
      useClaude ? CLAUDE_TIMEOUT_MS : MARKET_TIMEOUT_MS,
      'check dividends'
    );
    if (!res.ok) return useClaude ? withoutClaude() : { dividends: [], claudeOk: false };
    const data = await res.json() as DividendQuote[];
    const dividends = Array.isArray(data) ? data : [];
    return { dividends, claudeOk: !useClaude || res.headers.get('X-Claude-Status') === 'ok' };
  } catch (e) {
    if (useClaude) return withoutClaude();
    return { dividends: handleApiError(e, 'check dividends', []) as DividendQuote[], claudeOk: false };
  }
};

// ─── Inflation card ──────────────────────────────────────────────────────────

/** Official CPI; falls back to the copy bundled with the app when the server cannot be reached */
export const fetchCpi = async (): Promise<CpiData | null> => {
  try {
    const res = await authFetch('/api/market/cpi');
    if (res.ok) return await res.json() as CpiData;
  } catch (e) {
    console.warn('CPI from server failed, using bundled copy', e);
  }
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}data/cpi-snapshot.json`);
    if (res.ok) return { ...(await res.json() as CpiData), snapshot: true };
  } catch (e) {
    console.warn('Bundled CPI copy missing', e);
  }
  return null;
};

/** Daily USD → SGD / MYR rates since `start`, for converting old trades at their own day's rate */
export const fetchFxHistory = async (start: string): Promise<FxHistory | null> => {
  try {
    const res = await authFetch(`/api/market/fx-history?start=${encodeURIComponent(start)}`);
    return res.ok ? await res.json() as FxHistory : null;
  } catch (e) {
    console.warn('FX history unavailable', e);
    return null;
  }
};

/** Claude reads the latest official headline inflation (null when Claude could not answer) */
export const checkCpiWithClaude = async (): Promise<{ sg: { month: string; yoy: number; url: string } | null; my: { month: string; yoy: number; url: string } | null } | null> => {
  try {
    const res = await authFetch('/api/market/cpi/check', { method: 'POST' });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
};

/** Claude groups food remarks into comparable items (null when Claude could not answer) */
export const groupFoodItems = async (remarks: string[]): Promise<{ remark: string; item: string; comparable: boolean }[] | null> => {
  try {
    const res = await authFetch('/api/ai/items', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ remarks }),
    });
    if (!res.ok) return null;
    const data = await res.json() as { items?: { remark: string; item: string; comparable: boolean }[] };
    return data.items ?? [];
  } catch {
    return null;
  }
};
