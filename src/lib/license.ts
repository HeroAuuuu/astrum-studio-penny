/** Membership on the client: device identity, activation, token refresh, 爱发电 purchase flow. */
import { useSettings, type LicenseInfo } from '../store/settings'

export interface PlanOption {
  id: string
  name: string
  price: string
  days: number
  desc: string
  url: string
}
export interface LicenseConfig {
  purchase: boolean
  /** codes are handed out by 爱发电 auto-delivery; order-number redemption is off */
  delivery?: boolean
  plans: PlanOption[]
  limits: { free: { dailyWrites: number; maxBytes: number }; pro: { dailyWrites: number; maxBytes: number }; maxDevices: number; freeSync?: boolean; graceDays?: number }
}

const DEVICE_KEY = 'penny-device-id'
const CLAIM_KEY = 'penny-pending-claim'

export function deviceId() {
  try {
    let id = localStorage.getItem(DEVICE_KEY)
    if (!id) {
      id = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('')
      localStorage.setItem(DEVICE_KEY, id)
    }
    return id
  } catch {
    return 'no-storage'
  }
}

export function deviceName() {
  const ua = navigator.userAgent
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Mac/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : '设备'
  const br = /Edg\//.test(ua) ? 'Edge' : /MicroMessenger/.test(ua) ? '微信' : /Chrome\//.test(ua) && !/Edg/.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : ''
  return [os, br].filter(Boolean).join(' · ')
}

export function isPro(s = useSettings.getState()) {
  const l = s.license
  return !!(s.licenseToken && l && !l.problem && (!l.expiresAt || l.expiresAt > Date.now()))
}

async function call(path: string, body?: unknown) {
  const res = await fetch('/api/license/' + path, body === undefined ? { cache: 'no-store' } : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const j = await res.json().catch(() => ({}))
  if (!res.ok) {
    const e = new Error(j.message || `请求失败（${res.status}）`) as Error & { code?: string; status?: number }
    e.code = j.error
    e.status = res.status
    throw e
  }
  return j
}

let configCache: Promise<LicenseConfig> | null = null
export function getConfig() {
  if (!configCache) configCache = call('config').catch((e) => ((configCache = null), Promise.reject(e)))
  return configCache
}

function store(j: { token?: string; license: LicenseInfo; device?: string }) {
  useSettings.getState().set({
    ...(j.token ? { licenseToken: j.token, syncPausedUntil: 0, syncPauseReason: '' } : {}),
    license: { ...j.license, device: j.device },
    licenseCheckedAt: Date.now(),
  })
}

/**
 * Activate a code. While this device holds an active timed membership the new code is added
 * on top of it (renewal: the expiry moves later) instead of starting a separate licence.
 */
export async function activate(code: string) {
  const renew = useSettings.getState().licenseToken || undefined
  const j = await call('activate', { code, deviceId: deviceId(), deviceName: deviceName(), renew })
  store(j)
  return Object.assign(j.license as LicenseInfo, { renewed: !!j.renewed })
}

/** Refresh at most every 12h (or when forced). Marks the licence with a problem when the server rejects it. */
export async function refreshLicense(force = false) {
  const s = useSettings.getState()
  if (!s.licenseToken) return
  if (!force && Date.now() - s.licenseCheckedAt < 12 * 3600_000) return
  try {
    store(await call('refresh', { token: s.licenseToken, deviceId: deviceId() }))
  } catch (e) {
    const err = e as Error & { status?: number }
    if (err.status === 401 || err.status === 403) {
      useSettings.getState().set({ licenseToken: '', license: s.license ? { ...s.license, problem: err.message } : null, licenseCheckedAt: Date.now() })
    }
  }
}

export async function removeDevice(id: string) {
  const s = useSettings.getState()
  store(await call('devices', { token: s.licenseToken, deviceId: deviceId(), remove: id }))
}

export async function resetDevices(code: string) {
  await call('reset', { code })
}

export function signOutLicense() {
  useSettings.getState().set({ licenseToken: '', license: null, licenseCheckedAt: 0 })
}

/* ---------------- purchase on 爱发电 ---------------- */

/** Opens 爱发电. Returns true when the order carries our claim id (the app can then activate by itself). */
export function startPurchase(plan: PlanOption) {
  const claimable = plan.url.includes('{cid}')
  const cid = [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, '0')).join('')
  if (claimable) {
    try {
      localStorage.setItem(CLAIM_KEY, JSON.stringify({ cid, at: Date.now(), plan: plan.name }))
    } catch {
      /* noop */
    }
  }
  window.open(plan.url.replace('{cid}', cid), '_blank', 'noopener')
  return claimable
}

export function pendingPurchase(): { cid: string; at: number; plan: string } | null {
  try {
    const p = JSON.parse(localStorage.getItem(CLAIM_KEY) || 'null')
    if (p && Date.now() - p.at < 7 * 86_400_000) return p
  } catch {
    /* noop */
  }
  return null
}

export function clearPendingPurchase() {
  try {
    localStorage.removeItem(CLAIM_KEY)
  } catch {
    /* noop */
  }
}

/** If a purchase started in this browser has been paid, fetch its code and activate it. */
export async function checkPendingPurchase() {
  const p = pendingPurchase()
  if (!p) return null
  const j = await call('claim?cid=' + p.cid)
  if (!j.code) return null
  const lic = await activate(j.code)
  clearPendingPurchase()
  return { code: j.code as string, license: lic }
}

export async function redeemOrder(orderNo: string) {
  const j = await call('redeem-order', { orderNo })
  const lic = await activate(j.code)
  return { code: j.code as string, license: lic }
}
