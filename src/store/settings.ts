import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export type Theme = 'light' | 'dark' | 'system'
export type Accent = 'violet' | 'blue' | 'teal' | 'green' | 'orange' | 'pink'

export interface ProviderConfig {
  apiKey: string
  baseURL: string
  model: string
  visionModel?: string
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
  set: (patch: Partial<Omit<Settings, 'set' | 'setProvider'>>) => void
  setProvider: (id: string, patch: Partial<ProviderConfig>) => void
}

export const useSettings = create<Settings>()(
  persist(
    (set) => ({
      theme: 'system',
      accent: 'violet',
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
      set: (patch) => set(patch),
      setProvider: (id, patch) =>
        set((s) => ({
          providers: {
            ...s.providers,
            [id]: { ...(s.providers[id] ?? { apiKey: '', baseURL: '', model: '' }), ...patch },
          },
        })),
    }),
    { name: 'penny-settings', version: 1 },
  ),
)

export function applyTheme(theme: Theme, accent: Accent) {
  const dark = theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches)
  document.documentElement.classList.toggle('dark', dark)
  document.documentElement.dataset.accent = accent
  const meta = document.querySelector('meta[name="theme-color"]')
  meta?.setAttribute('content', dark ? '#0b0b12' : '#f8f7fc')
}
