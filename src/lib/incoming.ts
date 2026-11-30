/**
 * Entry points from outside the app:
 *   /add?text=午饭15                      → quick entry, recognised right away (iOS 快捷指令, any automation)
 *   /add?amount=15&note=午饭&type=expense → the entry form, pre-filled
 *   /share?shared=1                        → content shared to Penny on Android (stashed by sw-extra.js)
 */
import { useUI } from '../store/ui'
import { fileToDataURL } from './io'

export const ADD_URL = 'https://penny.astrumstudio.top/add?text='

async function takeShared(): Promise<{ text: string; images: string[] } | null> {
  if (!('caches' in window)) return null
  const cache = await caches.open('penny-share')
  const meta = await cache.match('/__share/meta')
  if (!meta) return null
  const m = (await meta.json()) as { text: string; images: number; at: number }
  const images: string[] = []
  for (let i = 0; i < m.images; i++) {
    const r = await cache.match(`/__share/img-${i}`)
    if (r) {
      const blob = await r.blob()
      images.push(await fileToDataURL(new File([blob], `share-${i}`, { type: blob.type || 'image/png' })))
    }
  }
  for (const k of await cache.keys()) await cache.delete(k)
  // stale shares (app was closed before it could pick them up) are dropped
  return Date.now() - m.at < 10 * 60_000 ? { text: m.text, images } : null
}

/** Returns true when the URL was an incoming entry (and the address bar was cleaned up). */
export async function handleIncoming(): Promise<boolean> {
  const { pathname, search } = window.location
  if (pathname !== '/add' && pathname !== '/share') return false
  const q = new URLSearchParams(search)
  history.replaceState(null, '', '/')
  const ui = useUI.getState()
  if (pathname === '/share') {
    const s = await takeShared().catch(() => null)
    if (s && (s.text || s.images.length)) ui.openQuick({ text: s.text, images: s.images })
    return true
  }
  const text = (q.get('text') || '').trim().slice(0, 2000)
  const amount = parseFloat(q.get('amount') || '')
  if (q.has('amount')) {
    const type = q.get('type') === 'income' ? 'income' : 'expense'
    ui.openForm(amount > 0 || q.get('note') ? { draft: { type, ...(amount > 0 ? { amount } : {}), note: (q.get('note') || '').slice(0, 60), ...(q.get('cat') ? { categoryId: q.get('cat')! } : {}) } } : undefined)
  } else if (text) ui.openQuick({ text })
  else ui.openQuick()
  return true
}
