import clsx from 'clsx'
import { motion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import { Delete, Fingerprint, Lock } from 'lucide-react'
import { useSettings } from '../store/settings'
import { useUI } from '../store/ui'
import { lockedOutUntil, verifyBio, verifyPin } from '../lib/applock'
import { confirmDialog } from './ui/overlay'
import { clearAll } from '../lib/demo'
import { db } from '../lib/db'

/** Digit pad with dots; calls onDone when `len` digits are entered. */
export function PinPad({ len, onDone, error, disabled }: { len: number; onDone: (pin: string) => void; error?: boolean; disabled?: boolean }) {
  const [pin, setPin] = useState('')
  useEffect(() => {
    if (error) setPin('')
  }, [error])
  const press = (k: string) => {
    if (disabled) return
    if (k === 'del') return setPin(pin.slice(0, -1))
    if (pin.length >= len) return
    const n = pin + k
    setPin(n)
    if (n.length === len) setTimeout(() => onDone(n), 80)
  }
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) press(e.key)
      else if (e.key === 'Backspace') press('del')
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  })
  useEffect(() => {
    if (pin.length === len) {
      const t = setTimeout(() => setPin(''), 500)
      return () => clearTimeout(t)
    }
  }, [pin, len])
  return (
    <div className="flex flex-col items-center">
      <motion.div animate={error ? { x: [0, -10, 10, -6, 6, 0] } : {}} transition={{ duration: 0.35 }} className="flex gap-3.5 py-2" aria-label={`已输入 ${pin.length} 位`}>
        {Array.from({ length: len }, (_, i) => (
          <span key={i} className={clsx('size-3.5 rounded-full border-2 transition', i < pin.length ? 'border-fg bg-fg' : 'border-line-strong', error && 'border-expense bg-expense')} />
        ))}
      </motion.div>
      <div className="mt-4 grid grid-cols-3 gap-[clamp(8px,1.6dvh,12px)]">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'del'].map((k) =>
          k ? (
            <button
              key={k}
              type="button"
              disabled={disabled}
              onClick={() => press(k)}
              aria-label={k === 'del' ? '删除' : k}
              className={clsx('num flex size-[clamp(56px,9.5dvh,72px)] items-center justify-center rounded-full text-[26px] font-medium transition active:scale-95 disabled:opacity-40', k === 'del' ? 'text-fg-2' : 'bg-surface-2 active:bg-surface-3')}
            >
              {k === 'del' ? <Delete className="size-6" /> : k}
            </button>
          ) : (
            <span key="blank" />
          ),
        )}
      </div>
    </div>
  )
}

/** Full-screen lock; also decides when to lock (start-up, after time in the background). */
export function AppLock() {
  const { locked, setLocked } = useUI()
  const lockHash = useSettings((s) => s.lockHash)
  const lockLen = useSettings((s) => s.lockLen)
  const bioId = useSettings((s) => s.lockBioId)
  const after = useSettings((s) => s.lockAfterMin)
  const hiddenAt = useRef(0)
  const [err, setErr] = useState(0)
  const [wait, setWait] = useState(0)

  // relock after being in the background long enough ("立即" also hides the app-switcher preview)
  useEffect(() => {
    if (!lockHash) return
    const h = () => {
      if (document.visibilityState === 'hidden') {
        hiddenAt.current = Date.now()
        if (after === 0) setLocked(true)
      } else if (hiddenAt.current && Date.now() - hiddenAt.current >= after * 60_000) setLocked(true)
    }
    document.addEventListener('visibilitychange', h)
    return () => document.removeEventListener('visibilitychange', h)
  }, [lockHash, after, setLocked])

  useEffect(() => {
    if (!lockHash && locked) setLocked(false)
  }, [lockHash, locked, setLocked])

  // countdown while locked out after too many wrong PINs
  useEffect(() => {
    if (!locked) return
    const t = setInterval(() => setWait(Math.max(0, Math.ceil((lockedOutUntil() - Date.now()) / 1000))), 500)
    return () => clearInterval(t)
  }, [locked])

  if (!locked || !lockHash) return null

  async function bio() {
    try {
      if (await verifyBio()) setLocked(false)
    } catch {
      /* cancelled */
    }
  }

  async function forgot() {
    const ok = await confirmDialog({
      title: '忘记密码？',
      detail: '为了不让别人绕过 App 锁，只能清除这台设备上的全部数据和设置（包括同步密钥和 AI 的 API Key）后重新开始。开过同步的话，之后用同步密钥就能把账本恢复回来。',
      danger: true,
      okText: '清除并重新开始',
    })
    if (!ok) return
    await clearAll()
    await Promise.all([db.categories.clear(), db.accounts.clear(), db.meta.clear()])
    localStorage.clear()
    location.replace('/')
  }

  return (
    <div className="fixed inset-0 z-[80] flex flex-col items-center justify-center overflow-y-auto bg-bg px-6 pb-[max(env(safe-area-inset-bottom),24px)] pt-[max(env(safe-area-inset-top),24px)]" role="dialog" aria-modal="true" aria-label="App 已锁定">
      <span className="flex size-12 items-center justify-center rounded-2xl bg-fg text-bg">
        <Lock className="size-6" />
      </span>
      <div className="mt-4 text-[18px] font-semibold">输入密码解锁 Penny</div>
      <div className={clsx('mt-1 h-5 text-[13px]', err ? 'text-expense' : 'text-muted')}>{wait ? `尝试次数过多，${wait} 秒后再试` : err ? '密码不对，再试一次' : ''}</div>
      <div className="mt-4">
        <PinPad
          len={lockLen}
          error={!!err}
          disabled={wait > 0}
          onDone={async (pin) => {
            if (await verifyPin(pin)) {
              setErr(0)
              setLocked(false)
            } else {
              setErr((e) => e + 1)
              setWait(Math.max(0, Math.ceil((lockedOutUntil() - Date.now()) / 1000)))
            }
          }}
        />
      </div>
      <div className="mt-5 flex items-center gap-6 text-[13.5px]">
        {bioId && (
          <button type="button" onClick={bio} className="flex items-center gap-1.5 font-medium text-accent">
            <Fingerprint className="size-5" /> 面容 / 指纹
          </button>
        )}
        <button type="button" onClick={forgot} className="text-muted hover:text-fg">
          忘记密码
        </button>
      </div>
    </div>
  )
}
