import { createClient } from '@supabase/supabase-js'

/**
 * Supabase client — uses ONLY the safe-public env vars (Architecture §4.4):
 *   VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY
 * The service-role key and every other secret NEVER appear in frontend code.
 *
 * In M1a both values are placeholders in .env.example; they are filled with
 * the owner's real project credentials at M1b (owner is arranging Supabase).
 */
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY

/**
 * M1a: credentials are placeholders, so the app must still LOAD for
 * foundation testing. Without .env the client points at an invalid host —
 * every query fails fast into the hooks' error state, and a loud console
 * warning explains why. Real credentials arrive at M1b.
 */
export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey)

if (!isSupabaseConfigured && import.meta.env.DEV) {
  console.warn(
    '[KK Chicken] Missing VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY. ' +
      'Copy .env.example to .env and fill them (M1b). Data queries will fail until then.',
  )
}

export const supabase = createClient(
  supabaseUrl || 'https://placeholder.invalid',
  supabaseAnonKey || 'placeholder-anon-key',
)
