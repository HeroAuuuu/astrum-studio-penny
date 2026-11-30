import { lazy, Suspense, useEffect } from 'react'
import { BrowserRouter, Route, Routes, useNavigate } from 'react-router-dom'
import { MotionConfig } from 'motion/react'
import { registerSW } from 'virtual:pwa-register'
import { Layout } from './components/Layout'
import { TransactionForm } from './components/TransactionForm'
import { QuickAI } from './components/QuickAI'
import { CommandPalette } from './components/CommandPalette'
import { ConfirmHost, Toaster, toast } from './components/ui/overlay'
import { Spinner } from './components/ui'
import Dashboard from './pages/Dashboard'
import Bills from './pages/Bills'
import { ensureSeed } from './lib/defaults'
import { Onboarding, shouldOnboard } from './components/Onboarding'
import { startPrefsMirror } from './lib/prefsSync'
import { handleIncoming } from './lib/incoming'
import { AppLock } from './components/AppLock'
import { runRecurring } from './lib/tx'
import { checkReminder } from './lib/reminder'
import { startAutoSync } from './lib/sync'
import { listenForInstall } from './lib/install'
import { checkPendingPurchase, refreshLicense } from './lib/license'
import { applyTheme, useSettings } from './store/settings'
import { useUI } from './store/ui'

const Stats = lazy(() => import('./pages/Stats'))
const Chat = lazy(() => import('./pages/Chat'))
const Plan = lazy(() => import('./pages/Plan'))
const Settings = lazy(() => import('./pages/Settings'))
const Year = lazy(() => import('./pages/Year'))
const Admin = lazy(() => import('./pages/Admin'))
const Security = lazy(() => import('./pages/Security'))
const Me = lazy(() => import('./pages/Me'))

function Shortcuts() {
  const nav = useNavigate()
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const ui = useUI.getState()
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        ui.setPalette(!ui.palette)
        return
      }
      const t = e.target as HTMLElement
      if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable) return
      if (ui.form.open || ui.quick.open || ui.palette || e.metaKey || e.ctrlKey || e.altKey) return
      if (document.querySelector('[role="dialog"]')) return
      const k = e.key.toLowerCase()
      if (k === 'n') {
        e.preventDefault()
        ui.openForm()
      } else if (k === 'a') {
        e.preventDefault()
        ui.openQuick()
      } else if (k === '/') {
        e.preventDefault()
        nav('/ai')
      }
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [nav])
  return null
}

function Fallback() {
  return (
    <div className="flex h-[60vh] items-center justify-center text-accent">
      <Spinner className="size-6" />
    </div>
  )
}

export default function App() {
  const theme = useSettings((s) => s.theme)
  const accent = useSettings((s) => s.accent)

  useEffect(() => {
    applyTheme(theme, accent)
    if (theme !== 'system') return
    const q = matchMedia('(prefers-color-scheme: dark)')
    const h = () => applyTheme('system', accent)
    q.addEventListener('change', h)
    return () => q.removeEventListener('change', h)
  }, [theme, accent])

  useEffect(() => {
    listenForInstall()
    refreshLicense().catch(() => {})
    const claim = () =>
      checkPendingPurchase()
        .then((r) => r && toast.success('付款成功，会员已激活'))
        .catch(() => {})
    claim()
    const onVisible = () => document.visibilityState === 'visible' && claim()
    document.addEventListener('visibilitychange', onVisible)
    let stopSync: (() => void) | undefined
    let stopPrefs: (() => void) | undefined
    ensureSeed()
      .then(async () => {
        // opened from a shortcut / automation / Android share: go straight to recording
        if (await handleIncoming().catch(() => false)) return
        // brand-new, empty book: walk through 生活费 / 账户 / 固定支出 / 预算 first (sync joiners skip it once data arrives)
        // not over the admin console or the security page (people land there directly)
        if (!/^\/(admin|security)/.test(location.pathname) && (await shouldOnboard())) useUI.getState().setOnboarding(true)
      })
      .then(() => {
        stopPrefs = startPrefsMirror()
        stopSync = startAutoSync()
      })
      .then(runRecurring)
      .then((n) => n && toast.info(`已自动记入 ${n} 笔周期账目`))
      .catch(console.error)
    navigator.storage?.persist?.().catch(() => {})
    checkReminder().catch(() => {})
    const timer = setInterval(() => checkReminder().catch(() => {}), 60_000)
    const update = registerSW({
      onNeedRefresh() {
        toast.info('发现新版本', { label: '刷新', run: () => update(true) })
      },
    })
    return () => {
      clearInterval(timer)
      stopSync?.()
      stopPrefs?.()
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])

  return (
    <MotionConfig reducedMotion="user">
      <BrowserRouter>
        <Shortcuts />
        <Suspense fallback={<Fallback />}>
          <Routes>
            <Route element={<Layout />}>
              <Route index element={<Dashboard />} />
              <Route path="bills" element={<Bills />} />
              <Route path="stats" element={<Stats />} />
              <Route path="ai" element={<Chat />} />
              <Route path="plan" element={<Plan />} />
              <Route path="year" element={<Year />} />
              <Route path="admin" element={<Admin />} />
              <Route path="security" element={<Security />} />
              <Route path="settings" element={<Settings />} />
              <Route path="settings/:section" element={<Settings />} />
              <Route path="me" element={<Me />} />
              <Route path="*" element={<Dashboard />} />
            </Route>
          </Routes>
        </Suspense>
        <AppLock />
        <Onboarding />
        <TransactionForm />
        <QuickAI />
        <CommandPalette />
        <ConfirmHost />
        <Toaster />
      </BrowserRouter>
    </MotionConfig>
  )
}
