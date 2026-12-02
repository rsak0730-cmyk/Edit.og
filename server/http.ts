// Minimal dependency-free HTTP router + helpers with per-route timeouts,
// per-IP rate limiting, HTTPS enforcement and provider-isolated error handling.

import http from 'node:http'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { config } from './config.ts'
import { getRateLimiter, clientIp } from './security.ts'

export type Handler = (req: RequestCtx) => Promise<ResponseCtx | void> | ResponseCtx | void

export type Route = {
  method: string
  pattern: RegExp
  paramNames: string[]
  handler: Handler
}

export type RequestCtx = {
  method: string
  path: string
  query: URLSearchParams
  params: Record<string, string>
  headers: Headers
  body: any
  /** Set when the route handler wants the request to abort early. */
  signal: AbortSignal
}

export type ResponseCtx = {
  status?: number
  body: any
  headers?: Record<string, string>
}

export function json(body: any, status = 200): ResponseCtx {
  return { status, body, headers: { 'Content-Type': 'application/json; charset=utf-8' } }
}

export function errorResponse(status: number, message: string, code?: string): ResponseCtx {
  return json({ error: message, code }, status)
}

export function notFound(): ResponseCtx {
  return errorResponse(404, 'Not found', 'NOT_FOUND')
}

export function redirect(location: string): ResponseCtx {
  return { status: 302, body: null, headers: { Location: location } }
}

// --- Cookie helpers ----------------------------------------------------
// Set an HttpOnly, SameSite=Lax cookie (safe for the OAuth callback redirect).
export function setCookie(name: string, value: string, maxAgeSec: number): ResponseCtx {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSec}`,
  ]
  return { status: 200, body: null, headers: { 'Set-Cookie': parts.join('; ') } }
}

// Parse the Cookie header into a map.
export function parseCookies(headers: Headers): Record<string, string> {
  const out: Record<string, string> = {}
  const raw = headers.get('cookie') || ''
  for (const pair of raw.split(';')) {
    const idx = pair.indexOf('=')
    if (idx > 0) {
      const k = pair.slice(0, idx).trim()
      const v = pair.slice(idx + 1).trim()
      if (k) out[k] = decodeURIComponent(v)
    }
  }
  return out
}

// --- Router -------------------------------------------------------------

export class Router {
  private routes: Route[] = []

  add(method: string, pattern: string, handler: Handler): this {
    const paramNames: string[] = []
    const regexSrc = pattern
      .replace(/:([A-Za-z_]\w*)/g, (_, name) => {
        paramNames.push(name)
        return '([^/]+)'
      })
      .replace(/\//g, '\\/')
    this.routes.push({ method, pattern: new RegExp(`^${regexSrc}$`), paramNames, handler })
    return this
  }

  get(p: string, h: Handler) { return this.add('GET', p, h) }
  post(p: string, h: Handler) { return this.add('POST', p, h) }
  delete(p: string, h: Handler) { return this.add('DELETE', p, h) }

  async dispatch(req: RequestCtx): Promise<ResponseCtx> {
    for (const route of this.routes) {
      if (route.method !== req.method) continue
      const m = route.pattern.exec(req.path)
      if (!m) continue
      req.params = {}
      route.paramNames.forEach((name, i) => {
        req.params[name] = decodeURIComponent(m[i + 1])
      })
      return await route.handler(req)
    }
    return notFound()
  }
}

// --- Server bootstrap --------------------------------------------------

export function createServer(router: Router) {
  const handle = async (req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`)
    const path = url.pathname
    const method = (req.method || 'GET').toUpperCase()

    // HTTPS enforcement: redirect plain HTTP -> HTTPS in production.
    if (config.forceHttps && req.socket.encrypted === false) {
      const httpsUrl = `https://${req.headers.host}${req.url}`
      res.writeHead(301, { Location: httpsUrl })
      res.end()
      return
    }

    if (method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Guest-Id',
      })
      res.end()
      return
    }

    // Per-IP rate limiting (protects the backend and providers).
    const headers = new Headers(req.headers as Record<string, string>)
    const ip = clientIp(headers)
    const rate = getRateLimiter().check(ip)
    if (!rate.allowed) {
      res.writeHead(429, {
        'Content-Type': 'application/json; charset=utf-8',
        'Retry-After': String(rate.retryAfter),
        'Access-Control-Allow-Origin': '*',
      })
      res.end(JSON.stringify({ error: 'Rate limit exceeded', code: 'RATE_LIMITED' }))
      return
    }

    let body: any = undefined
    if (method === 'POST' || method === 'PUT' || method === 'PATCH') {
      const chunks: Buffer[] = []
      for await (const chunk of req) chunks.push(chunk as Buffer)
      const raw = Buffer.concat(chunks).toString('utf8')
      if (raw) {
        try { body = JSON.parse(raw) } catch { return send(res, errorResponse(400, 'Invalid JSON body', 'BAD_JSON')) }
      }
    }

    const ctx: RequestCtx = {
      method,
      path,
      query: url.searchParams,
      params: {},
      headers,
      body,
      signal: AbortSignal.timeout(config.outboundTimeoutMs * (config.maxRetries + 1) + 2000),
    }

    // Enforce a total route timeout so a hung provider call can't hold a socket.
    const timeout = setTimeout(() => {
      if (!res.headersSent) send(res, errorResponse(504, 'Gateway timeout', 'TIMEOUT'))
    }, (config.outboundTimeoutMs * (config.maxRetries + 1) + 2000) + 5000)

    try {
      const result = await router.dispatch(ctx)
      clearTimeout(timeout)
      send(res, result)
    } catch (err) {
      clearTimeout(timeout)
      // Never leak stack traces or secrets to the client.
      console.error(`[route] ${method} ${path} failed:`, err)
      send(res, errorResponse(500, 'Internal server error', 'INTERNAL'))
    }
  }

  return http.createServer(handle)
}

function send(res: ServerResponse, r: ResponseCtx): void {
  const status = r.status ?? 200
  const headers = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Guest-Id',
  }
  res.writeHead(status, { ...headers, ...(r.headers || {}) })
  // Redirects and empty responses have no JSON body.
  res.end(r.body === null || r.body === undefined ? '' : JSON.stringify(r.body))
}
