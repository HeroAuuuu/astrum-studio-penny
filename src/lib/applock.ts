/**
 * App 锁 — a privacy screen, not encryption: the ledger itself stays as it is in the browser.
 * PIN: PBKDF2-SHA256 (100k) with a random salt; wrong attempts back off.
 * Face ID / 指纹: a WebAuthn platform credential; a successful user-verified assertion unlocks.
 */
import { useSettings } from '../store/settings'

const enc = new TextEncoder()
const hex = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('')
const b64 = (b: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const unb64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))

async function hashPin(pin: string, salt: string) {
  const key = await crypto.subtle.importKey('raw', enc.encode(pin), 'PBKDF2', false, ['deriveBits'])
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: enc.encode('penny/lock/' + salt), iterations: 100_000, hash: 'SHA-256' }, key, 256))
}

export async function setPin(pin: string) {
  const salt = hex(crypto.getRandomValues(new Uint8Array(16)))
  useSettings.getState().set({ lockHash: await hashPin(pin, salt), lockSalt: salt, lockLen: pin.length })
}

export function disableLock() {
  useSettings.getState().set({ lockHash: '', lockSalt: '', lockBioId: '' })
}

/* ---------- attempts: 5 free, then 30s, 1min, 2min… ---------- */
const FAIL_KEY = 'penny-lock-fails'
function fails(): { n: number; until: number } {
  try {
    return JSON.parse(localStorage.getItem(FAIL_KEY) || '{"n":0,"until":0}')
  } catch {
    return { n: 0, until: 0 }
  }
}
export const lockedOutUntil = () => fails().until

export async function verifyPin(pin: string): Promise<boolean> {
  const s = useSettings.getState()
  const f = fails()
  if (f.until > Date.now()) return false
  const ok = (await hashPin(pin, s.lockSalt)) === s.lockHash
  if (ok) localStorage.removeItem(FAIL_KEY)
  else {
    const n = f.n + 1
    const wait = n >= 5 ? 30_000 * 2 ** Math.min(n - 5, 6) : 0
    localStorage.setItem(FAIL_KEY, JSON.stringify({ n, until: wait ? Date.now() + wait : 0 }))
  }
  return ok
}

/* ---------- Face ID / 指纹 ---------- */
export async function bioAvailable() {
  try {
    return !!window.PublicKeyCredential && (await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable())
  } catch {
    return false
  }
}

export async function enrollBio() {
  const cred = (await navigator.credentials.create({
    publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      rp: { name: 'Penny', id: location.hostname },
      user: { id: crypto.getRandomValues(new Uint8Array(16)), name: 'penny-lock', displayName: 'Penny App 锁' },
      pubKeyCredParams: [
        { type: 'public-key', alg: -7 },
        { type: 'public-key', alg: -257 },
      ],
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' },
      timeout: 60_000,
    },
  })) as PublicKeyCredential | null
  if (!cred) throw new Error('没有完成验证')
  useSettings.getState().set({ lockBioId: b64(cred.rawId) })
}

export async function verifyBio() {
  const id = useSettings.getState().lockBioId
  if (!id) return false
  const a = await navigator.credentials.get({
    publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      rpId: location.hostname,
      allowCredentials: [{ type: 'public-key', id: unb64(id) }],
      userVerification: 'required',
      timeout: 60_000,
    },
  })
  return !!a
}
