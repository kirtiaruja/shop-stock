import { lazy, Suspense, useState, type ReactNode } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider, useAuth, usePermissions } from './lib/auth'
import { supabaseConfigured } from './lib/supabase'
import { Spinner, ToastProvider } from './components/ui'
import Layout from './components/Layout'
import Login from './pages/Login'
import Home from './pages/Home'
import { PendingApproval, SetupNeeded } from './pages/Status'
import Dashboard from './pages/Dashboard'
import NewSale from './pages/NewSale'

// less-used screens load on demand to keep the first load fast on phones
const Sales = lazy(() => import('./pages/Sales'))
const WhatsApp = lazy(() => import('./pages/WhatsApp'))
const NewPurchase = lazy(() => import('./pages/NewPurchase'))
const Purchases = lazy(() => import('./pages/Purchases'))
const Products = lazy(() => import('./pages/Products'))
const Customers = lazy(() => import('./pages/Customers'))
const Users = lazy(() => import('./pages/Users'))
const Suppliers = lazy(() => import('./pages/Suppliers'))
const Dues = lazy(() => import('./pages/Dues'))
const Payments = lazy(() => import('./pages/Payments'))
const ShopProfile = lazy(() => import('./pages/ShopProfile'))
const DashboardGroups = lazy(() => import('./pages/DashboardGroups'))
const Usage = lazy(() => import('./pages/Usage'))
const Expenses = lazy(() => import('./pages/Expenses'))

function Guard({ need, children }: { need: 'manager' | 'admin'; children: ReactNode }) {
  const { isManager, isAdmin } = usePermissions()
  const ok = need === 'admin' ? isAdmin : isManager
  return ok ? <>{children}</> : <Navigate to="/" replace />
}

// logged out: the home page first, then the sign-in box
function Welcome() {
  const [view, setView] = useState<'home' | 'in' | 'up'>('home')
  if (view === 'home') return <Home onSignIn={() => setView('in')} onSignUp={() => setView('up')} />
  return <Login key={view} initialMode={view} onBack={() => setView('home')} />
}

function Shell() {
  const { session, profile, loading } = useAuth()
  if (loading) return <Spinner />
  if (!session) return <Welcome />
  if (!profile) return <Spinner label="Loading your account…" />
  if (!profile.active) return <PendingApproval />

  return (
    <Suspense fallback={<Spinner />}>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<Dashboard />} />
          <Route path="sale/new" element={<NewSale />} />
          <Route path="sales" element={<Sales />} />
          <Route path="whatsapp" element={<WhatsApp />} />
          <Route path="products" element={<Products />} />
          <Route path="customers" element={<Customers />} />
          <Route path="dues" element={<Dues />} />
          <Route path="payments" element={<Payments />} />
          <Route path="expenses" element={<Expenses />} />
          <Route path="suppliers" element={<Guard need="manager"><Suppliers /></Guard>} />
          <Route path="purchase/new" element={<Guard need="manager"><NewPurchase /></Guard>} />
          <Route path="purchases" element={<Guard need="manager"><Purchases /></Guard>} />
          <Route path="users" element={<Guard need="admin"><Users /></Guard>} />
          <Route path="groups" element={<Guard need="manager"><DashboardGroups /></Guard>} />
          <Route path="usage" element={<Guard need="admin"><Usage /></Guard>} />
          <Route path="shop" element={<Guard need="admin"><ShopProfile /></Guard>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </Suspense>
  )
}

export default function App() {
  if (!supabaseConfigured) return <SetupNeeded />
  return (
    <BrowserRouter>
      <ToastProvider>
        <AuthProvider>
          <Shell />
        </AuthProvider>
      </ToastProvider>
    </BrowserRouter>
  )
}
