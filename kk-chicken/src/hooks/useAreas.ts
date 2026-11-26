import { useEffect, useState } from 'react'
import type { DeliveryArea } from '@/types/domain'
import { supabase, isSupabaseConfigured } from '@/lib/supabaseClient'
import { DEMO_AREAS } from '@/lib/demoData'

export interface UseAreasResult {
  areas: DeliveryArea[]
  loading: boolean
  error: string | null
  isDemo: boolean
}

/**
 * Public "We deliver to" EXAMPLE areas (§4.1: anon SELECT where is_active).
 * v3.2 owner correction: these are illustrations ONLY — eligibility always
 * comes from the live Google driving-distance check in edge functions (§7),
 * for ANY locality within 30 KM by road, listed or not.
 */
export function useAreas(): UseAreasResult {
  const [areas, setAreas] = useState<DeliveryArea[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [isDemo, setIsDemo] = useState(false)

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setAreas(DEMO_AREAS)
      setIsDemo(true)
      setLoading(false)
      return
    }
    let cancelled = false
    setLoading(true)
    supabase
      .from('delivery_areas')
      .select('*')
      .eq('is_active', true)
      .order('area_name')
      .then(({ data, error }) => {
        if (cancelled) return
        if (error) setError(error.message)
        else setAreas((data ?? []) as DeliveryArea[])
        setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  return { areas, loading, error, isDemo }
}
