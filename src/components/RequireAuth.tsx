// Protected route wrapper – redirects unauthenticated users to /staff
import { useEffect, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'

export default function RequireAuth({ children }: { children: ReactNode }) {
  const navigate = useNavigate()
  const [checking, setChecking] = useState(true)

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (!data.session) {
        navigate('/staff', { replace: true })
      }
      setChecking(false)
    })
    // Logged out in another tab, or the session could not be refreshed: leave the protected page.
    const { data: sub } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') navigate('/staff', { replace: true })
    })
    return () => sub.subscription.unsubscribe()
  }, [navigate])

  if (checking) {
    return (
      <main className="min-h-screen bg-slate-950 text-white flex items-center justify-center">
        <p className="text-slate-500 animate-pulse text-sm">Checking session…</p>
      </main>
    )
  }

  return <>{children}</>
}
