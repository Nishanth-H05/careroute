// App root – declares client-side routes; admin and staff pages are lazy-loaded to keep / fast
import { lazy, Suspense } from 'react'
import { BrowserRouter, Routes, Route } from 'react-router-dom'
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

export default function App() {
  return (
    <BrowserRouter>
      <Suspense fallback={<RouteFallback />}>
        <Routes>
          <Route path="/" element={<PatientSearch />} />
          <Route path="/staff" element={<StaffLogin />} />
          <Route path="/staff/dashboard" element={<StaffDashboard />} />
          <Route path="/admin" element={<AdminDashboard />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  )
}
