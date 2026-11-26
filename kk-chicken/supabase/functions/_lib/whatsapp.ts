/**
 * KK Chicken — WhatsApp Business Cloud API client for edge functions (M5).
 *
 * Pure TypeScript (no Deno-only APIs) so the logic is testable with tsx
 * (scripts/test-notification-logic.ts), exactly like _lib/rules.ts and
 * _lib/razorpay.ts.
 *
 * SECURITY (§4.4):
 *  - WHATSAPP_ACCESS_TOKEN / WHATSAPP_PHONE_NUMBER_ID / WHATSAPP_OWNER_PHONE
 *    are edge-function SECRETS read via env — never hardcoded, never sent to
 *    the frontend, never logged.
 *  - Messages are sent through the OFFICIAL Meta Graph API
 *    (POST /{version}/{phone_number_id}/messages) with a Bearer token.
 *  - Business-initiated messages use a PRE-APPROVED Meta template
 *    (owner_order_paid, 10 ordered body params — see README).
 *  - WHATSAPP_BUSINESS_ACCOUNT_ID is NOT needed to send messages via the
 *    phone number id — it is deliberately not read anywhere.
 *  - API errors and timeouts are handled: sendWhatsAppTemplate NEVER throws.
 */

// ---------------------------------------------------------------------------
// Configuration (placeholder secrets — set with `supabase secrets set`)
// ---------------------------------------------------------------------------
export const DEFAULT_WHATSAPP_API_VERSION = 'v21.0' // real Graph API release; override via WHATSAPP_API_VERSION
export const OWNER_ORDER_PAID_TEMPLATE = 'owner_order_paid'
export const OWNER_TEMPLATE_LANGUAGE = 'en'
export const WHATSAPP_TIMEOUT_MS = 10_000

export interface WhatsAppConfig {
  accessToken: string
  phoneNumberId: string
  apiVersion: string
  ownerPhone: string
  /** optional overrides — defaults keep the constants above */
  templateName?: string
  templateLanguage?: string
}

interface EnvLike {
  get(key: string): string | undefined
}

/**
 * Read the M5 secrets from the edge-function environment ONLY.
 * Returns null when anything required is missing (feature disabled —
 * callers must record the missing configuration and never crash).
 */
export function getWhatsAppConfig(env: EnvLike): WhatsAppConfig | null {
  const accessToken = (env.get('WHATSAPP_ACCESS_TOKEN') ?? '').trim()
  const phoneNumberId = (env.get('WHATSAPP_PHONE_NUMBER_ID') ?? '').trim()
  const ownerPhone = (env.get('WHATSAPP_OWNER_PHONE') ?? '').trim()
  const apiVersion = (env.get('WHATSAPP_API_VERSION') ?? '').trim()
  const templateName = (env.get('WHATSAPP_TEMPLATE_NAME') ?? '').trim()
  const templateLanguage = (env.get('WHATSAPP_TEMPLATE_LANG') ?? '').trim()

  if (!accessToken || !phoneNumberId || !ownerPhone) return null

  return {
    accessToken,
    phoneNumberId,
    apiVersion: /^v\d+\.\d+$/.test(apiVersion) ? apiVersion : DEFAULT_WHATSAPP_API_VERSION,
    ownerPhone: normalizeWhatsAppPhone(ownerPhone),
    templateName: templateName || OWNER_ORDER_PAID_TEMPLATE,
    templateLanguage: templateLanguage || OWNER_TEMPLATE_LANGUAGE,
  }
}

/** E.164-ish: optional +, 10–15 digits (the owner's mobile with country code) */
export function normalizeWhatsAppPhone(phone: string): string {
  const digits = phone.replace(/[\s()-]/g, '').replace(/^\+/, '')
  return digits
}

export function isValidWhatsAppPhone(phone: string): boolean {
  return /^\d{10,15}$/.test(normalizeWhatsAppPhone(phone))
}

// ---------------------------------------------------------------------------
// Money formatting (deterministic Indian grouping — no locale dependency)
// ---------------------------------------------------------------------------
export function formatRupees(amount: number): string {
  const rounded = Math.round(amount * 100) / 100
  const [int, dec] = rounded.toFixed(2).split('.')
  let grouped = int
  if (int.length > 3) {
    const last3 = int.slice(-3)
    const rest = int.slice(0, -3)
    grouped = rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + last3
  }
  return `₹${grouped}.${dec}`
}

// ---------------------------------------------------------------------------
// Owner notification content (§ requirement 3)
// ---------------------------------------------------------------------------
export interface OwnerNotificationData {
  orderNumber: string
  customerName: string
  customerPhone: string
  /** one string: house, street, landmark, PIN (already composed server-side) */
  deliveryAddress: string
  items: { name: string; weightG: number }[]
  subtotal: number
  deliveryFee: number
  totalPaid: number
  deliveryDate: string
  slotLabel: string
  razorpayPaymentId: string
}

/** grams → human kg string: 1500 → "1.5 kg", 250 → "250 g" */
export function formatWeightForMessage(weightG: number): string {
  if (weightG % 1000 === 0) return `${weightG / 1000} kg`
  if (weightG >= 1000) return `${Math.round((weightG / 1000) * 100) / 100} kg`
  return `${weightG} g`
}

/**
 * The 10 ordered body parameters of the approved `owner_order_paid` template.
 * Meta allows at most 10 body params — the whole notification fits exactly.
 * Pure + deterministic so the exact message content is testable.
 */
export function buildOwnerTemplateParams(data: OwnerNotificationData): string[] {
  const itemLines = data.items
    .map((i) => `• ${i.name} — ${formatWeightForMessage(i.weightG)}`)
    .join('\n')
  return [
    data.orderNumber,
    data.customerName,
    data.customerPhone,
    data.deliveryAddress,
    itemLines,
    formatRupees(data.subtotal),
    formatRupees(data.deliveryFee),
    formatRupees(data.totalPaid),
    `${data.deliveryDate} · ${data.slotLabel}`,
    `${data.razorpayPaymentId} — VERIFIED / PAID`,
  ]
}

/** Human-readable preview of the same content (tests + documentation). */
export function buildOwnerMessagePreview(data: OwnerNotificationData): string {
  return [
    `NEW PAID ORDER ${data.orderNumber}`,
    ``,
    `Customer: ${data.customerName} (${data.customerPhone})`,
    `Address: ${data.deliveryAddress}`,
    ``,
    `Items:`,
    ...data.items.map((i) => `• ${i.name} — ${formatWeightForMessage(i.weightG)}`),
    ``,
    `Subtotal: ${formatRupees(data.subtotal)}`,
    `Delivery: ${formatRupees(data.deliveryFee)}`,
    `Total paid: ${formatRupees(data.totalPaid)}`,
    `Delivery: ${data.deliveryDate} · ${data.slotLabel}`,
    `Payment: ${data.razorpayPaymentId} — VERIFIED / PAID`,
  ].join('\n')
}

// ---------------------------------------------------------------------------
// Official Graph API client (messages endpoint)
// ---------------------------------------------------------------------------
const GRAPH_API_BASE = 'https://graph.facebook.com'

export type WhatsAppSendResult =
  | { ok: true; messageId: string; status: string | null }
  | { ok: false; error: string }

interface GraphMessageResponse {
  messages?: { id?: string; message_status?: string }[]
  error?: { message?: string; code?: number; type?: string }
}

/**
 * Send the approved template via the official Cloud API.
 * - never throws (network errors, timeouts and API errors become ok:false)
 * - NEVER logs or returns the access token
 * - a result is ok:true ONLY when Meta accepted the message (message id present)
 */
export async function sendWhatsAppTemplate(
  config: WhatsAppConfig,
  to: string,
  templateName: string,
  languageCode: string,
  bodyParams: string[],
  fetchImpl: typeof fetch = fetch,
): Promise<WhatsAppSendResult> {
  if (!isValidWhatsAppPhone(to)) {
    return { ok: false, error: 'invalid_recipient_phone' }
  }
  const url = `${GRAPH_API_BASE}/${config.apiVersion}/${config.phoneNumberId}/messages`
  let res: Response
  try {
    res = await fetchImpl(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: normalizeWhatsAppPhone(to),
        type: 'template',
        template: {
          name: templateName,
          language: { code: languageCode },
          components: [
            {
              type: 'body',
              parameters: bodyParams.map((text) => ({ type: 'text', text })),
            },
          ],
        },
      }),
      signal: AbortSignal.timeout(WHATSAPP_TIMEOUT_MS),
    })
  } catch (_e) {
    // timeout / network failure — safe to report, never throws
    return { ok: false, error: 'whatsapp_network_error' }
  }

  const data = (await res.json().catch(() => null)) as GraphMessageResponse | null
  if (!res.ok || data?.error) {
    const detail = data?.error?.message
      ? `${data.error.code ?? res.status}: ${data.error.message}`
      : `http_${res.status}`
    return { ok: false, error: detail }
  }
  const message = data?.messages?.[0]
  if (!message?.id) {
    return { ok: false, error: `whatsapp_no_message_id_http_${res.status}` }
  }
  return {
    ok: true,
    messageId: String(message.id),
    status: message.message_status ? String(message.message_status) : null,
  }
}
