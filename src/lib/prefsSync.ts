/**
 * Settings & AI configuration travel with the (end-to-end encrypted) sync, as rows in the `meta` table:
 *
 *   pref:<name>            general settings (nickname, 账期起始日, default account, accent, AI persona…)
 *   pref:provider:<id>     AI provider config without the key (base URL, model, vision model, context window)
 *   secret:apikey:<id>     the API key — only while 「同步 API Key」 is on
 *
 * One row per setting, each with `updatedAt`, so the sync's three-way merge works per setting and the
 * latest change wins. Rows written just to make existing values known use updatedAt = 1, so any real
 * change (updatedAt = now) on another device beats them, and a fresh device takes the cloud's values.
 *
 * Device-specific things never sync: light/dark theme, reminders, hide-amounts, current currency,
 * storage accounts (坚果云 / GitHub), sync key, membership.
 */
import { db } from './db'
import { useSettings, type ProviderConfig, type Settings } from '../store/settings'

const GENERAL = ['nickname', 'monthStartDay', 'defaultAccountId', 'accent', 'currency', 'aiPersona', 'aiAutoCategory', 'temperature', 'aiProvider'] as const
type GeneralKey = (typeof GENERAL)[number]

const PREF = 'pref:'
const PROV = 'pref:provider:'
const KEY = 'secret:apikey:'

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
const providerPublic = (c?: ProviderConfig) => {
  if (!c) return null
  const { apiKey: _omit, ...rest } = c // eslint-disable-line @typescript-eslint/no-unused-vars
  return Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined && v !== ''))
}

let applying = false

async function writeRow(key: string, value: unknown, updatedAt = Date.now()) {
  const cur = await db.meta.get(key)
  if (cur && same(cur.value, value)) return
  if (cur && updatedAt === 1) return // a baseline never overwrites a real row
  await db.meta.put({ key, value, updatedAt } as never)
}

const defaults = () => (useSettings as unknown as { getInitialState?: () => Settings }).getInitialState?.()

/** Make this device's customised values known (as baselines that lose to any real change). */
async function seedGeneral() {
  const s = useSettings.getState()
  const d = defaults()
  for (const k of GENERAL) if (!d || !same(s[k], d[k])) await writeRow(PREF + k, s[k], 1)
  for (const [id, c] of Object.entries(s.providers)) {
    const pub = providerPublic(c)
    if (pub && Object.keys(pub).length) await writeRow(PROV + id, pub, 1)
  }
}

/** Apply synced rows to this device's settings. Called after every sync and at start-up. */
export async function applyPrefs() {
  const s = useSettings.getState()
  if (!s.syncPrefs && !s.syncApiKeys) return
  const rows = await db.meta.where('key').startsWithAnyOf(PREF, KEY).toArray()
  const patch: Partial<Settings> = {}
  const providers = { ...s.providers }
  let provChanged = false
  for (const r of rows) {
    if (s.syncPrefs && r.key.startsWith(PROV)) {
      const id = r.key.slice(PROV.length)
      const cur = providers[id] ?? { apiKey: '', baseURL: '', model: '' }
      const next = { ...cur, ...(r.value as Partial<ProviderConfig>) }
      if (!same(providerPublic(cur), providerPublic(next))) {
        providers[id] = next
        provChanged = true
      }
    } else if (s.syncPrefs && r.key.startsWith(PREF)) {
      const k = r.key.slice(PREF.length) as GeneralKey
      if ((GENERAL as readonly string[]).includes(k) && !same(s[k], r.value)) (patch as Record<string, unknown>)[k] = r.value
    } else if (s.syncApiKeys && r.key.startsWith(KEY)) {
      const id = r.key.slice(KEY.length)
      const cur = providers[id] ?? { apiKey: '', baseURL: '', model: '' }
      if (typeof r.value === 'string' && r.value !== cur.apiKey) {
        providers[id] = { ...cur, apiKey: r.value }
        provChanged = true
      }
    }
  }
  if (provChanged) patch.providers = providers
  if (!Object.keys(patch).length) return
  applying = true
  try {
    s.set(patch)
  } finally {
    applying = false
  }
}

/** How many API keys other devices have put in the sync (shown while the switch is off). */
export const syncedKeyCount = () => db.meta.where('key').startsWith(KEY).count()

/** Turn 同步设置 on/off on this device. */
export async function setSyncPrefs(on: boolean) {
  useSettings.getState().set({ syncPrefs: on })
  if (on) {
    await seedGeneral()
    await applyPrefs()
  }
}

/**
 * Turn 同步 API Key on/off. On: keys already in the sync win, this device adds the ones the sync lacks.
 * Off: the keys are removed from the sync (every device keeps the keys it already has).
 */
export async function setSyncApiKeys(on: boolean) {
  const s = useSettings.getState()
  s.set({ syncApiKeys: on })
  if (on) {
    for (const [id, c] of Object.entries(s.providers)) {
      if (c.apiKey && !(await db.meta.get(KEY + id))) await writeRow(KEY + id, c.apiKey)
    }
    await applyPrefs()
  } else {
    const keys = await db.meta.where('key').startsWith(KEY).primaryKeys()
    if (keys.length) await db.meta.bulkDelete(keys)
  }
}

/** Mirror changes made on this device into rows (which marks the ledger dirty → auto sync). */
export function startPrefsMirror() {
  if (useSettings.getState().syncPrefs) seedGeneral().then(applyPrefs).catch(console.error)
  else applyPrefs().catch(console.error)
  return useSettings.subscribe((s, prev) => {
    if (applying) return
    const jobs: Promise<unknown>[] = []
    if (s.syncPrefs) {
      for (const k of GENERAL) if (!same(s[k], prev[k])) jobs.push(writeRow(PREF + k, s[k]))
      for (const id of new Set([...Object.keys(s.providers), ...Object.keys(prev.providers)])) {
        const a = providerPublic(s.providers[id])
        if (!same(a, providerPublic(prev.providers[id]))) jobs.push(writeRow(PROV + id, a ?? {}))
      }
    }
    if (s.syncApiKeys) {
      for (const id of Object.keys(s.providers)) {
        const k = s.providers[id]?.apiKey ?? ''
        if (k !== (prev.providers[id]?.apiKey ?? '')) jobs.push(k ? writeRow(KEY + id, k) : db.meta.delete(KEY + id))
      }
    }
    if (jobs.length) Promise.all(jobs).catch(console.error)
  })
}
