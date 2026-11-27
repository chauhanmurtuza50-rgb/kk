/**
 * Owner support channels — 100% configurable, NOTHING is invented.
 *
 * The owner sets these two SAFE-PUBLIC values in .env (they ship in the
 * browser bundle and are rendered as plain WhatsApp click-to-chat / tel:
 * links — no WhatsApp Cloud API, no widget, no gateway):
 *
 *   VITE_SUPPORT_WHATSAPP  — owner's WhatsApp number in international digits,
 *                            e.g. 919876543210 (used for wa.me click-to-chat)
 *   VITE_SUPPORT_PHONE     — owner's call number, any dialable format
 *                            (used for tel: links; may equal the WhatsApp no.)
 *
 * While a value is missing, the UI shows an explicit "not configured" hint
 * instead of a fake number.
 */

function readEnv(key: string): string {
  const v = (import.meta.env[key] as string | undefined)?.trim() ?? ''
  return v
}

export const supportWhatsApp = readEnv('VITE_SUPPORT_WHATSAPP')
export const supportPhone = readEnv('VITE_SUPPORT_PHONE')

/** wa.me click-to-chat URL (plain deep link — no API involved). */
export function whatsappChatUrl(message?: string): string | null {
  if (!/^\d{8,15}$/.test(supportWhatsApp)) return null
  const base = `https://wa.me/${supportWhatsApp}`
  return message ? `${base}?text=${encodeURIComponent(message)}` : base
}

/** tel: dialer URL. */
export function callUrl(): string | null {
  if (!supportPhone) return null
  return `tel:${supportPhone.replace(/[^\d+]/g, '')}`
}

/** Display form for the configured numbers ("+91 98765 43210" style). */
export function displayPhone(): { whatsapp: string | null; phone: string | null } {
  const fmt = (digits: string): string | null => {
    if (!/^\d{8,15}$/.test(digits)) return null
    const cc = digits.slice(0, 2)
    const rest = digits.slice(2)
    const groups = rest.replace(/(\d{5})(?=\d)/g, '$1 ').trim()
    return `+${cc} ${groups}`
  }
  return { whatsapp: fmt(supportWhatsApp), phone: fmt(supportPhone) }
}
