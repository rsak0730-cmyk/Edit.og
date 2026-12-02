// Outbound HTTP helper with retries + exponential backoff and timeouts.
// Used by every provider adapter so transient failures are handled uniformly.

import { config } from './config.ts'

export class ProviderError extends Error {
  status: number
  code: string
  constructor(message: string, status = 502, code = 'PROVIDER_ERROR') {
    super(message)
    this.name = 'ProviderError'
    this.status = status
    this.code = code
  }
}

export async function fetchJson<T = any>(
  url: string,
  options: RequestInit & { retries?: number } = {}
): Promise<T> {
  const retries = options.retries ?? config.maxRetries
  let lastErr: unknown

  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        ...options,
        signal: options.signal ?? AbortSignal.timeout(config.outboundTimeoutMs),
      })

      if (res.status === 429) {
        // Rate limited — back off harder and let the next retry re-check.
        const retryAfter = Number(res.headers.get('retry-after') || 0)
        const wait = retryAfter ? retryAfter * 1000 : Math.min(2000 * 2 ** attempt, 8000)
        if (attempt < retries) { await sleep(wait); continue }
        throw new ProviderError('Provider rate limit exceeded', 429, 'RATE_LIMITED')
      }

      if (!res.ok) {
        // 4xx (except 429) are not retryable; 5xx are.
        const retryable = res.status >= 500
        if (retryable && attempt < retries) { await sleep(Math.min(500 * 2 ** attempt, 4000)); continue }
        throw new ProviderError(`Provider responded ${res.status}`, res.status, 'PROVIDER_HTTP')
      }

      const text = await res.text()
      if (!text) return undefined as T
      return JSON.parse(text) as T
    } catch (err) {
      lastErr = err
      if (err instanceof ProviderError && !(err.status >= 500)) throw err
      if (attempt < retries) { await sleep(Math.min(400 * 2 ** attempt, 3000)); continue }
    }
  }

  throw new ProviderError(
    lastErr instanceof Error ? lastErr.message : 'Provider request failed',
    502,
    'PROVIDER_UNAVAILABLE'
  )
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

// Build a URL with query params, skipping empty values.
export function buildUrl(base: string, params: Record<string, string | number | undefined | null>): string {
  const u = new URL(base)
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === '') continue
    u.searchParams.set(k, String(v))
  }
  return u.toString()
}
