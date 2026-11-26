/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Safe-public Supabase project URL (placeholder until owner provides credentials — M1b) */
  readonly VITE_SUPABASE_URL: string
  /** Safe-public Supabase anon key (placeholder until owner provides credentials — M1b) */
  readonly VITE_SUPABASE_ANON_KEY: string
  /** Safe-public Razorpay key id — public by design; the SECRET never lives here (M4) */
  readonly VITE_RAZORPAY_KEY_ID: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
