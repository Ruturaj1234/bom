import { useEffect, Suspense, lazy } from 'react'
import { Routes, Route, Navigate } from 'react-router-dom'
import { initAuthListener, useAuthStore } from '@/store/authStore'
import { AppLayout } from '@/components/layout/AppLayout'
import { PageLoader } from '@/components/ui/LoadingSpinner'

// Auth
const LoginPage = lazy(() => import('@/pages/auth/LoginPage'))

// Engineer
const DashboardPage   = lazy(() => import('@/pages/engineer/DashboardPage'))
const QuickBomPage    = lazy(() => import('@/pages/engineer/QuickBomPage'))
const CustomBomPage   = lazy(() => import('@/pages/engineer/CustomBomPage'))
const BomResultPage   = lazy(() => import('@/pages/engineer/BomResultPage'))
const BomHistoryPage  = lazy(() => import('@/pages/engineer/BomHistoryPage'))
const RulesPage       = lazy(() => import('@/pages/engineer/RulesPage'))
const CataloguePage   = lazy(() => import('@/pages/engineer/CataloguePage'))

// Admin
const AdminDashboardPage = lazy(() => import('@/pages/admin/AdminDashboardPage'))
const AdminCataloguePage = lazy(() => import('@/pages/admin/AdminCataloguePage'))
const UsersPage          = lazy(() => import('@/pages/admin/UsersPage'))
const AdminRulesPage     = lazy(() => import('@/pages/admin/AdminRulesPage'))

// Shared
const NotFoundPage = lazy(() => import('@/pages/shared/NotFoundPage'))

function RequireAuth({ children, adminOnly = false }: { children: JSX.Element; adminOnly?: boolean }) {
  const { firebaseUser, profile, initialized } = useAuthStore()
  if (!initialized) return <PageLoader />
  if (!firebaseUser) return <Navigate to="/login" replace />
  if (adminOnly && profile?.role !== 'admin') return <Navigate to="/dashboard" replace />
  return children
}

export default function App() {
  useEffect(() => { initAuthListener() }, [])

  return (
    <Suspense fallback={<PageLoader />}>
      <Routes>
        {/* Auth */}
        <Route path="/login" element={<LoginPage />} />

        {/* Engineer + Admin shared layout */}
        <Route element={<RequireAuth><AppLayout /></RequireAuth>}>
          {/* Engineer routes */}
          <Route path="/dashboard"    element={<DashboardPage />} />
          <Route path="/bom/quick"    element={<QuickBomPage />} />
          <Route path="/bom/custom"   element={<CustomBomPage />} />
          <Route path="/bom/history"  element={<BomHistoryPage />} />
          <Route path="/bom/:id"      element={<BomResultPage />} />
          <Route path="/rules"        element={<RulesPage />} />
          <Route path="/catalogue"    element={<CataloguePage />} />

          {/* Admin routes */}
          <Route path="/admin/dashboard" element={<RequireAuth adminOnly><AdminDashboardPage /></RequireAuth>} />
          <Route path="/admin/users"     element={<RequireAuth adminOnly><UsersPage /></RequireAuth>} />
          <Route path="/admin/rules"     element={<RequireAuth adminOnly><AdminRulesPage /></RequireAuth>} />
          <Route path="/admin/catalogue" element={<RequireAuth adminOnly><AdminCataloguePage /></RequireAuth>} />
          <Route path="/admin/boms"      element={<RequireAuth adminOnly><BomHistoryPage /></RequireAuth>} />
        </Route>

        {/* Root redirect */}
        <Route path="/" element={<RootRedirect />} />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </Suspense>
  )
}

function RootRedirect() {
  const { profile, initialized } = useAuthStore()
  if (!initialized) return <PageLoader />
  if (!profile) return <Navigate to="/login" replace />
  return <Navigate to={profile.role === 'admin' ? '/admin/dashboard' : '/dashboard'} replace />
}
