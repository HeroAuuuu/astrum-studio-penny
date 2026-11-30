import { create } from 'zustand'
import type { Transaction } from '../lib/db'
import { useSettings } from './settings'
import type { TxDraft } from '../lib/tx'

interface UI {
  form: { open: boolean; edit?: Transaction; draft?: Partial<TxDraft> }
  openForm: (opts?: { edit?: Transaction; draft?: Partial<TxDraft> }) => void
  closeForm: () => void
  quick: { open: boolean; text?: string; images?: string[] }
  openQuick: (opts?: { text?: string; images?: string[] }) => void
  closeQuick: () => void
  palette: boolean
  setPalette: (v: boolean) => void
  detail?: Transaction
  setDetail: (t?: Transaction) => void
  /** first-run setup (also re-runnable from settings) */
  onboarding: boolean
  setOnboarding: (v: boolean) => void
  /** App 锁 is showing */
  locked: boolean
  setLocked: (v: boolean) => void
}

export const useUI = create<UI>((set) => ({
  form: { open: false },
  openForm: (opts) => set({ form: { open: true, ...opts } }),
  closeForm: () => set((s) => ({ form: { ...s.form, open: false } })),
  quick: { open: false },
  openQuick: (opts) => set({ quick: { open: true, ...opts } }),
  closeQuick: () => set((s) => ({ quick: { ...s.quick, open: false } })),
  palette: false,
  setPalette: (palette) => set({ palette }),
  setDetail: (detail) => set({ detail }),
  onboarding: false,
  setOnboarding: (onboarding) => set({ onboarding }),
  // settings hydrate synchronously from localStorage, so a locked app never flashes its content
  locked: !!useSettings.getState().lockHash,
  setLocked: (locked) => set({ locked }),
}))
