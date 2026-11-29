import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { OLD_DEFAULT_URLS, RETIRED_MODELS } from '../lib/ai/providers'

export type Theme = 'light' | 'dark' | 'system'
export type Accent = 'ink' | 'forest' | 'navy' | 'brick' | 'ochre' | 'plum'

export interface ProviderConfig {
  apiKey: string
  baseURL: string
  model: string
  visionModel?: string
  /** context window override in tokens */
  contextWindow?: number
}

export interface Settings {
  theme: Theme
  accent: Accent
  currency: string
  monthStartDay: number
  hideAmounts: boolean
  defaultAccountId: string
  nickname: string
  // AI
  aiProvider: string
  providers: Record<string, ProviderConfig>
  temperature: number
  aiPersona: 'buddy' | 'pro' | 'strict'
  aiAutoCategory: boolean
  onboarded: boolean
  reminderOn: boolean
  syncKey: string
  syncLastAt: number
  syncVersion: number
  reminderTime: string
  set: (patch: Partial<Omit<Settings, 'set' | 'setProvider'>>) => void
  setProvider: (id: string, patch: Partial<ProviderConfig>) => void
}

export const useSettings = create<Settings>()(
  persist(
    (set) => ({
      theme: 'system',
      accent: 'ink',
      currency: '¥',
      monthStartDay: 1,
      hideAmounts: false,
      defaultAccountId: 'wechat',
      nickname: '',
      aiProvider: 'deepseek',
      providers: {},
      temperature: 0.4,
      aiPersona: 'buddy',
      aiAutoCategory: true,
      onboarded: false,
      reminderOn: false,
      syncKey: '',
      syncLastAt: 0,
      syncVersion: 0,
      reminderTime: '21:30',
      set: (patch) => set(patch),
      setProvider: (id, patch) =>
        set((s) => ({
          providers: {
            ...s.providers,
            [id]: { ...(s.providers[id] ?? { apiKey: '', baseURL: '', model: '' }), ...patch },
          },
        })),
    }),
    {
      name: 'penny-settings',
      version: 3,
      migrate: (state, version) => {
        const s = state as Partial<Settings>
        if (version < 2) s.accent = 'ink'
        if (version < 3) {
          // providers retired some models; fall back to the current preset defaults
          for (const c of Object.values(s.providers ?? {})) {
            if (RETIRED_MODELS.has(c.model)) c.model = ''
            if (c.visionModel && RETIRED_MODELS.has(c.visionModel)) c.visionModel = undefined
            if (OLD_DEFAULT_URLS.has(c.baseURL)) c.baseURL = ''
          }
        }
        return s as Settings
      },
    },
  ),
)

export function applyTheme(theme: Theme, accent: Accent) {
  const dark = theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches)
  document.documentElement.classList.toggle('dark', dark)
  document.documentElement.dataset.accent = accent
  const meta = document.querySelector('meta[name="theme-color"]')
  meta?.setAttribute('content', dark ? '#1b1a18' : '#faf9f7')
}
