import { create } from 'zustand'

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

export const isStandalone = () =>
  matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true

export const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

export const isWeChat = () => /MicroMessenger/i.test(navigator.userAgent)

export const isMobile = () => matchMedia('(max-width: 767px)').matches || isIOS() || /Android/i.test(navigator.userAgent)

let deferred: BeforeInstallPromptEvent | null = null

export const useInstall = create<{ canPrompt: boolean; installed: boolean }>(() => ({ canPrompt: false, installed: false }))

/** Call once at startup: Chrome/Edge/Android fire this when the site is installable. */
export function listenForInstall() {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault()
    deferred = e as BeforeInstallPromptEvent
    useInstall.setState({ canPrompt: true })
  })
  window.addEventListener('appinstalled', () => {
    deferred = null
    useInstall.setState({ canPrompt: false, installed: true })
  })
}

export async function promptInstall() {
  if (!deferred) return false
  await deferred.prompt()
  const { outcome } = await deferred.userChoice
  deferred = null
  useInstall.setState({ canPrompt: false, installed: outcome === 'accepted' })
  return outcome === 'accepted'
}
