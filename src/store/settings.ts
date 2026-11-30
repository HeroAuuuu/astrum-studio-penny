import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { OLD_DEFAULT_URLS, RETIRED_MODELS } from '../lib/ai/providers'

export type Theme = 'light' | 'dark' | 'system'
export type Accent = 'ink' | 'forest' | 'navy' | 'brick' | 'ochre' | 'plum'

export interface SyncUsage {
  bytes: number
  maxBytes: number
  writes: number
  maxWrites: number
  /** ms timestamp the cloud copy will be deleted; 0 = kept; null = unknown */
  deleteAt: number | null
  at: number
}

export interface ProviderConfig {
  apiKey: string
  baseURL: string
  model: string
  visionModel?: string
  /** context window override in tokens */
  contextWindow?: number
}

export interface LicenseInfo {
  plan: string
  expiresAt: number
  days: number
  activatedAt: number
  maxDevices: number
  devices: { id: string; name: string; at: number; seen: number }[]
  /** this device's id as the server knows it */
  device?: string
  /** set when the server reported a problem (expired, banned, device removed) */
  problem?: string
}

export interface Settings {
  theme: Theme
  accent: Accent
  currency: string
  monthStartDay: number
  /** currency the entry form starts in (remembered while travelling) */
  fxCurrency: string
  hideAmounts: boolean
  defaultAccountId: string
  nickname: string
  // AI
  aiProvider: string
  providers: Record<string, ProviderConfig>
  temperature: number
  aiPersona: 'buddy' | 'pro' | 'strict'
  aiAutoCategory: boolean
  /** finished (or skipped) the first-run setup */
  onboarded: boolean
  reminderOn: boolean
  syncKey: string
  /** sync general settings + AI provider/model (per device switch) */
  syncPrefs: boolean
  /** also sync AI API keys (end-to-end encrypted, off by default) */
  syncApiKeys: boolean
  syncLastAt: number
  syncVersion: number | string
  syncBackend: 'official' | 'jianguoyun' | 'webdav' | 'gist'
  syncDav: { url: string; user: string; pass: string }
  syncGist: { token: string; gistId?: string }
  syncPausedUntil: number
  syncPauseReason: string
  /** last usage report from the official sync server */
  syncUsage: SyncUsage | null
  /** membership */
  licenseToken: string
  license: LicenseInfo | null
  licenseCheckedAt: number
  reminderTime: string
  /** App 锁: PBKDF2 hash of the PIN ('' = off), its salt and length, optional WebAuthn credential, relock delay */
  lockHash: string
  lockSalt: string
  lockLen: number
  lockBioId: string
  lockAfterMin: number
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
      fxCurrency: 'CNY',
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
      syncPrefs: true,
      syncApiKeys: false,
      syncLastAt: 0,
      syncVersion: 0,
      syncBackend: 'official',
      syncDav: { url: '', user: '', pass: '' },
      syncGist: { token: '' },
      syncPausedUntil: 0,
      syncPauseReason: '',
      syncUsage: null,
      licenseToken: '',
      license: null,
      licenseCheckedAt: 0,
      reminderTime: '21:30',
      lockHash: '',
      lockSalt: '',
      lockLen: 4,
      lockBioId: '',
      lockAfterMin: 1,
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
