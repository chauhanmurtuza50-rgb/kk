/**
 * Admin auth hook (M6 — §1 Admin Authentication).
 *
 * Supabase Auth email+password; ONLY profiles.role='admin' passes. The flow:
 *   1. signInWithPassword → Supabase Auth verifies the credential server-side.
 *   2. The profile row is then read THROUGH RLS (profiles_select_own allows
 *      only the caller's own row) — the role value can never be spoofed from
 *      the client.
 *   3. role !== 'admin' → immediate signOut; every subsequent privileged
 *      query would fail is_admin() RLS anyway (defense in depth).
 *
 * Customers remain guest checkout users: there is NO signUp anywhere in the
 * app — admin accounts are provisioned by the owner in the Supabase
 * Dashboard (Auth → Add user) and promoted with one SQL statement
 * (update public.profiles set role='admin' where id = '<uuid>';).
 * The service-role key never appears in frontend code (§4.4).
 *
 * The UI gate below is convenience only — the DATABASE (is_admin() RLS
 * policies, migration 0002) is the actual security boundary (§4.5).
 */

import { useCallback, useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase, isSupabaseConfigured } from '@/lib/supabaseClient'
import { fetchMyProfile } from '@/lib/adminData'
import type { AdminProfile } from '@/types/domain'

export interface UseAdminResult {
  /** null until the first session check completes */
  session: Session | null
  profile: AdminProfile | null
  isAdmin: boolean
  loading: boolean
  error: string | null
  signIn: (email: string, password: string) => Promise<{ ok: boolean; error: string | null }>
  signOut: () => Promise<void>
}

export function useAdmin(): UseAdminResult {
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<AdminProfile | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  // Resolve the initial session + role, then keep in sync with auth events
  // (sign-out in another tab, token refresh, expired session…).
  useEffect(() => {
    if (!isSupabaseConfigured) {
      setError('Supabase is not configured — admin login is unavailable.')
      setLoading(false)
      return
    }
    let cancelled = false

    async function resolve() {
      const { data } = await supabase.auth.getSession()
      const current = data.session ?? null
      if (cancelled) return
      setSession(current)
      if (current) {
        const res = await fetchMyProfile()
        if (cancelled) return
        if (res.ok) setProfile(res.data)
      } else {
        setProfile(null)
      }
      setLoading(false)
    }

    void resolve()

    const { data: sub } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession)
      if (!nextSession) {
        setProfile(null)
        setLoading(false)
        return
      }
      void fetchMyProfile().then((res) => {
        if (!cancelled && res.ok) setProfile(res.data)
      })
    })

    return () => {
      cancelled = true
      sub.subscription.unsubscribe()
    }
  }, [])

  const signIn = useCallback(
    async (email: string, password: string): Promise<{ ok: boolean; error: string | null }> => {
      setError(null)
      if (!isSupabaseConfigured) {
        return { ok: false, error: 'Supabase is not configured — admin login is unavailable.' }
      }
      const trimmed = email.trim()
      if (!trimmed || !password) {
        return { ok: false, error: 'Enter your email and password.' }
      }
      setLoading(true)
      const { error: authError } = await supabase.auth.signInWithPassword({
        email: trimmed,
        password,
      })
      if (authError) {
        setLoading(false)
        // Same message for wrong email / wrong password — never leak which.
        return {
          ok: false,
          error:
            authError.message === 'Email not confirmed'
              ? 'This account is not confirmed yet — contact the shop owner.'
              : 'Invalid email or password.',
        }
      }
      // Role gate — read through RLS, then sign out non-admins immediately.
      const res = await fetchMyProfile()
      setLoading(false)
      if (!res.ok) {
        await supabase.auth.signOut()
        return { ok: false, error: res.error }
      }
      if (!res.data || res.data.role !== 'admin') {
        await supabase.auth.signOut()
        return { ok: false, error: 'This account is not an administrator.' }
      }
      return { ok: true, error: null }
    },
    [],
  )

  const signOut = useCallback(async () => {
    await supabase.auth.signOut()
    setProfile(null)
    setSession(null)
  }, [])

  return {
    session,
    profile,
    isAdmin: Boolean(session && profile?.role === 'admin'),
    loading,
    error,
    signIn,
    signOut,
  }
}
