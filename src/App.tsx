// App root – declares client-side routes; admin and staff pages are lazy-loaded to keep / fast
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { BrowserRouter, Routes, Route, useLocation } from 'react-router-dom'
import { registerSW, type RegisterSWOptions } from 'virtual:pwa-register'
import PatientSearch from './pages/PatientSearch'

const StaffLogin = lazy(() => import('./pages/StaffLogin'))
const StaffDashboard = lazy(() => import('./pages/StaffDashboard'))
const AdminDashboard = lazy(() => import('./pages/AdminDashboard'))

function RouteFallback() {
  return (
    <main className="min-h-screen bg-slate-950 text-slate-300 flex items-center justify-center p-6 text-sm">
      Loading…
    </main>
  )
}

function isProtectedPortalPath(pathname: string): boolean {
  return pathname.startsWith('/staff') || pathname.startsWith('/admin')
}

function AppShell() {
  const { pathname } = useLocation()
  const [staffUpdateReady, setStaffUpdateReady] = useState(false)
  const reloadingRef = useRef(false)

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return

    let swRegistration: ServiceWorkerRegistration | undefined

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void swRegistration?.update().catch(() => {})
      }
    }

    document.addEventListener('visibilitychange', onVisibilityChange)

    const pwaOptions: RegisterSWOptions & { onNeedReload?: () => void } = {
      immediate: true,
      onNeedReload() {
        if (reloadingRef.current) return
        if (isProtectedPortalPath(window.location.pathname)) {
          setStaffUpdateReady(true)
        } else {
          reloadingRef.current = true
          window.location.reload()
        }
      },
      onRegisteredSW(_swUrl, registration) {
        swRegistration = registration
      },
    }

    registerSW(pwaOptions)

    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }, [])

  return (
    <>
      {staffUpdateReady && isProtectedPortalPath(pathname) && (
        <div
          role="status"
          aria-live="polite"
          className="bg-cyan-950 border-b border-cyan-700 text-cyan-100 px-4 py-2.5 text-sm flex flex-wrap items-center justify-between gap-2"
        >
          <span>New version available — save any edits before reloading.</span>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="bg-cyan-700 hover:bg-cyan-600 text-white text-xs font-semibold rounded-lg px-3 py-1.5 min-h-9 focus-visible:outline-2 focus-visible:outline-cyan-400"
          >
            Reload
          </button>
        </div>
      )}
      <Suspense fallback={<RouteFallback />}>
        <Routes>
          <Route path="/" element={<PatientSearch />} />
          <Route path="/staff" element={<StaffLogin />} />
          <Route path="/staff/dashboard" element={<StaffDashboard />} />
          <Route path="/admin" element={<AdminDashboard />} />
        </Routes>
      </Suspense>
    </>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <AppShell />
    </BrowserRouter>
  )
}
