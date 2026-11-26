import { useEffect, useState } from 'react'
import type { Product } from '@/types/domain'
import { supabase, isSupabaseConfigured } from '@/lib/supabaseClient'
import { DEMO_PRODUCTS } from '@/lib/demoData'

export interface UseProductsResult {
  products: Product[]
  loading: boolean
  error: string | null
  /** true when showing clearly-flagged demo data (Supabase not configured) */
  isDemo: boolean
}

/**
 * Fetch active products (RLS allows anon SELECT where is_active — §4.1).
 * Without configured credentials, returns clearly-flagged demo data so the
 * M2 storefront can be reviewed in the sandbox (replaced by real DB data
 * the moment .env holds the owner's Supabase values).
 */
export function useProducts(): UseProductsResult {
  const [products, setProducts] = useState<Product[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [isDemo, setIsDemo] = useState(false)

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setProducts(DEMO_PRODUCTS)
      setIsDemo(true)
      setLoading(false)
      return
    }
    let cancelled = false
    setLoading(true)
    supabase
      .from('products')
      .select('*')
      .eq('is_active', true)
      .order('sort_order')
      .then(({ data, error }) => {
        if (cancelled) return
        if (error) setError(error.message)
        else setProducts((data ?? []) as Product[])
        setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  return { products, loading, error, isDemo }
}
