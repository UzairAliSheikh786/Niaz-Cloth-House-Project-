export interface DailyExchangeRatePayload {
  base: 'USD';
  quote: 'PKR';
  pkrPerUsd: number;
  source: 'live' | 'cache' | 'fallback';
  provider: string;
  marketDate: string;
  fetchedAt: string;
  nextRefreshAt: string;
}

const DEFAULT_FALLBACK_PKR_PER_USD = 278.5;
const FX_TTL_MS = 6 * 3600 * 1000;

let cachedFx: { expiresAt: number; payload: DailyExchangeRatePayload } | null = null;
let lastKnownLiveFx: DailyExchangeRatePayload | null = null;

async function fetchJsonWithTimeout(url: string, timeoutMs = 4500): Promise<any> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

export async function getDailyExchangeRate(forceRefresh = false): Promise<{
  payload: DailyExchangeRatePayload;
  cacheStatus: 'HIT' | 'MISS' | 'FALLBACK';
}> {
  if (!forceRefresh && cachedFx && Date.now() < cachedFx.expiresAt) {
    return {
      payload: {
        ...cachedFx.payload,
        source: cachedFx.payload.source === 'fallback' ? 'fallback' : 'cache',
      },
      cacheStatus: 'HIT',
    };
  }

  const now = new Date();
  const nextRefresh = new Date(now.getTime() + FX_TTL_MS);
  let resolvedRate: number | null = null;
  let provider = 'open.er-api.com';
  let marketDate = now.toISOString().slice(0, 10);

  try {
    const data = await fetchJsonWithTimeout('https://open.er-api.com/v6/latest/USD', 4500);
    const rate = Number(data?.rates?.PKR);
    if (Number.isFinite(rate) && rate > 150 && rate < 600) {
      resolvedRate = Number(rate.toFixed(2));
      provider = 'open.er-api.com';
      if (data?.time_last_update_utc) {
        const parsed = new Date(data.time_last_update_utc);
        if (!Number.isNaN(parsed.getTime())) {
          marketDate = parsed.toISOString().slice(0, 10);
        }
      }
    }
  } catch {
    // Secondary fallback below
  }

  if (resolvedRate === null) {
    try {
      const data = await fetchJsonWithTimeout(
        'https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json',
        4500
      );
      const rate = Number(data?.usd?.pkr);
      if (Number.isFinite(rate) && rate > 150 && rate < 600) {
        resolvedRate = Number(rate.toFixed(2));
        provider = 'currency-api';
        if (typeof data?.date === 'string' && /^\d{4}-\d{2}-\d{2}/.test(data.date)) {
          marketDate = data.date.slice(0, 10);
        }
      }
    } catch {
      // Fallback below
    }
  }

  if (resolvedRate !== null) {
    const payload: DailyExchangeRatePayload = {
      base: 'USD',
      quote: 'PKR',
      pkrPerUsd: resolvedRate,
      source: 'live',
      provider,
      marketDate,
      fetchedAt: now.toISOString(),
      nextRefreshAt: nextRefresh.toISOString(),
    };
    lastKnownLiveFx = payload;
    cachedFx = { expiresAt: Date.now() + FX_TTL_MS, payload };
    return { payload, cacheStatus: 'MISS' };
  }

  const fallbackPayload: DailyExchangeRatePayload = lastKnownLiveFx
    ? { ...lastKnownLiveFx, source: 'cache' }
    : {
        base: 'USD',
        quote: 'PKR',
        pkrPerUsd: DEFAULT_FALLBACK_PKR_PER_USD,
        source: 'fallback',
        provider: 'baseline',
        marketDate,
        fetchedAt: now.toISOString(),
        nextRefreshAt: new Date(now.getTime() + 15 * 60 * 1000).toISOString(),
      };

  cachedFx = { expiresAt: Date.now() + 15 * 60 * 1000, payload: fallbackPayload };
  return { payload: fallbackPayload, cacheStatus: 'FALLBACK' };
}
