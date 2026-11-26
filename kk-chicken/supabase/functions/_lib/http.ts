/**
 * KK Chicken — shared HTTP helpers for edge functions (M3).
 * CORS, JSON responses, best-effort per-IP rate limiting.
 */

import {
  QUOTE_RATE_LIMIT,
  QUOTE_RATE_WINDOW_MS,
} from './rules.ts'

/** The storefront carries no cookies and the anon key is public by design —
 *  a permissive CORS policy is safe here (§4.4). */
export const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

export function errorResponse(message: string, status = 400): Response {
  return json({ ok: false, error: message }, status)
}

export function preflight(request: Request): Response | null {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return errorResponse('method_not_allowed', 405)
  return null
}

/** Extract the caller IP (edge gateway sets x-forwarded-for). */
export function clientIp(request: Request): string {
  const fwd = request.headers.get('x-forwarded-for') ?? ''
  return fwd.split(',')[0].trim() || 'unknown'
}

// ---------------------------------------------------------------------------
// Best-effort sliding-window rate limiter (per function instance).
// Purpose is Google API cost control; the delivery_quotes cache is the
// primary cost control (§4.3). Not distributed — documented limitation.
// ---------------------------------------------------------------------------
const hits = new Map<string, number[]>()

export function rateLimited(ip: string, limit = QUOTE_RATE_LIMIT, windowMs = QUOTE_RATE_WINDOW_MS): boolean {
  const now = Date.now()
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < windowMs)
  if (recent.length >= limit) {
    hits.set(ip, recent)
    return true
  }
  recent.push(now)
  hits.set(ip, recent)
  // opportunistic cleanup to keep the map bounded
  if (hits.size > 5000) {
    for (const [key, times] of hits) {
      if (times.every((t) => now - t >= windowMs)) hits.delete(key)
    }
  }
  return false
}
