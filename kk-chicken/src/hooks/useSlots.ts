import { useEffect, useState } from 'react'
import type { DeliverySlot } from '@/types/domain'
import { supabase, isSupabaseConfigured } from '@/lib/supabaseClient'
import { DEMO_SLOTS } from '@/lib/demoData'

export interface UseSlotsResult {
  slots: DeliverySlot[]
  loading: boolean
  error: string | null
  /** true when showing clearly-flagged demo slots (Supabase not configured) */
  isDemo: boolean
}

/**
 * Active delivery slots for the checkout date+slot picker (§4.1, §7).
 * RLS allows anon SELECT where is_active. Without configured credentials,
 * returns clearly-flagged demo slots (same pattern as useProducts).
 */
export function useSlots(): UseSlotsResult {
  const [slots, setSlots] = useState<DeliverySlot[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [isDemo, setIsDemo] = useState(false)

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setSlots(DEMO_SLOTS)
      setIsDemo(true)
      setLoading(false)
      return
    }
    let cancelled = false
    setLoading(true)
    supabase
      .from('delivery_slots')
      .select('*')
      .eq('is_active', true)
      .order('sort_order')
      .then(({ data, error }) => {
        if (cancelled) return
        if (error) setError(error.message)
        else setSlots((data ?? []) as DeliverySlot[])
        setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  return { slots, loading, error, isDemo }
}
