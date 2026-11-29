/**
 * End-to-end encrypted multi-device sync.
 *
 * - The user holds a random "sync key" (shown once, copied to other devices).
 * - id  = SHA-256(key)            → where the blob lives on the server
 * - aes = PBKDF2(key) → AES-GCM   → encrypts the gzipped snapshot on-device
 * - Merge is three-way against the snapshot from the last successful sync
 *   ("base"), so deletions and edits on either device are respected.
 *
 * Not synced: AI chats, API keys and other settings (they stay on each device).
 */
import { db, getMeta, setMeta } from './db'
import { useSettings } from '../store/settings'

const TABLES = ['transactions', 'categories', 'accounts', 'recurring', 'goals', 'debts', 'reports', 'meta'] as const
type TableName = (typeof TABLES)[number]
type Row = Record<string, unknown>
export type Snapshot = Record<TableName, Row[]>

/** meta keys that are device-local and must never be synced */
const LOCAL_META = /^(sync\.|seeded$|insights$|backup\.)/

const ENDPOINT = '/api/sync/'
const MAGIC = new TextEncoder().encode('PNY1')

/* ---------------- key handling ---------------- */

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ' // Crockford base32

export function generateSyncKey() {
  const bytes = crypto.getRandomValues(new Uint8Array(20)) // 160 bits
  let bits = 0
  let value = 0
  let out = ''
  for (const b of bytes) {
    value = (value << 8) | b
    bits += 8
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  return out.match(/.{4}/g)!.join('-')
}

export function normalizeSyncKey(k: string) {
  const s = k.toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1')
  return s.length === 32 && [...s].every((c) => ALPHABET.includes(c)) ? s.match(/.{4}/g)!.join('-') : null
}

const enc = new TextEncoder()
const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')

async function syncId(key: string) {
  return hex(await crypto.subtle.digest('SHA-256', enc.encode('penny/sync/id/v1:' + key)))
}

const keyCache = new Map<string, Promise<CryptoKey>>()
function aesKey(key: string) {
  if (!keyCache.has(key)) {
    keyCache.set(
      key,
      (async () => {
        const raw = await crypto.subtle.importKey('raw', enc.encode(key), 'PBKDF2', false, ['deriveKey'])
        return crypto.subtle.deriveKey(
          { name: 'PBKDF2', salt: enc.encode('penny/sync/salt/v1'), iterations: 210_000, hash: 'SHA-256' },
          raw,
          { name: 'AES-GCM', length: 256 },
          false,
          ['encrypt', 'decrypt'],
        )
      })(),
    )
  }
  return keyCache.get(key)!
}

async function pipe(data: Uint8Array, stream: CompressionStream | DecompressionStream) {
  return new Uint8Array(await new Response(new Blob([data as BlobPart]).stream().pipeThrough(stream)).arrayBuffer())
}

async function encrypt(key: string, snap: Snapshot) {
  const zipped = await pipe(enc.encode(JSON.stringify(snap)), new CompressionStream('gzip'))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(key), zipped as BufferSource))
  const out = new Uint8Array(MAGIC.length + iv.length + ct.length)
  out.set(MAGIC, 0)
  out.set(iv, MAGIC.length)
  out.set(ct, MAGIC.length + iv.length)
  return out
}

async function decrypt(key: string, data: Uint8Array): Promise<Snapshot> {
  if (new TextDecoder().decode(data.slice(0, 4)) !== 'PNY1') throw new Error('云端数据格式不正确')
  const iv = data.slice(4, 16)
  let plain: ArrayBuffer
  try {
    plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, await aesKey(key), data.slice(16))
  } catch {
    throw new Error('无法解密云端数据：同步密钥不正确')
  }
  const json = new TextDecoder().decode(await pipe(new Uint8Array(plain), new DecompressionStream('gzip')))
  return JSON.parse(json)
}

/* ---------------- snapshot + three-way merge ---------------- */

const idOf = (t: TableName, r: Row) => String(t === 'meta' ? r.key : r.id)

function stable(v: unknown): string {
  if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']'
  if (v && typeof v === 'object')
    return '{' + Object.keys(v as Row).filter((k) => (v as Row)[k] !== undefined).sort().map((k) => JSON.stringify(k) + ':' + stable((v as Row)[k])).join(',') + '}'
  return JSON.stringify(v) ?? 'null'
}
function hash(r: Row) {
  const s = stable(r)
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(36) + s.length.toString(36)
}

type Base = Record<string, Record<string, string>>

async function localSnapshot(): Promise<Snapshot> {
  const snap = {} as Snapshot
  for (const t of TABLES) {
    const rows = (await db.table(t).toArray()) as Row[]
    snap[t] = t === 'meta' ? rows.filter((r) => !LOCAL_META.test(String(r.key))) : rows
  }
  return snap
}

const stamp = (r: Row) => Number(r.updatedAt ?? r.createdAt ?? 0)

export function mergeSnapshots(local: Snapshot, remote: Snapshot, base: Base) {
  // A device joining for the first time has no base: on conflicts the cloud copy wins,
  // so a fresh device's default categories never overwrite customised ones.
  const firstJoin = Object.keys(base).length === 0
  const merged = {} as Snapshot
  for (const t of TABLES) {
    const L = new Map((local[t] ?? []).map((r) => [idOf(t, r), r]))
    const R = new Map((remote[t] ?? []).map((r) => [idOf(t, r), r]))
    const B = base[t] ?? {}
    const out: Row[] = []
    for (const id of new Set([...L.keys(), ...R.keys()])) {
      const l = L.get(id)
      const r = R.get(id)
      const b = B[id]
      if (l && r) {
        const hl = hash(l)
        const hr = hash(r)
        if (hl === hr || b === hr) out.push(l) // same, or only local changed
        else if (b === hl) out.push(r) // only remote changed
        else if (firstJoin) out.push(r)
        else out.push(stamp(r) > stamp(l) ? r : l) // both changed: newest wins
      } else if (l) {
        // remote lacks it: new locally, or deleted remotely (drop only if untouched here)
        if (b === undefined || b !== hash(l)) out.push(l)
      } else if (r) {
        // local lacks it: new remotely, or deleted locally (re-add only if changed remotely)
        if (b === undefined || b !== hash(r)) out.push(r)
      }
    }
    merged[t] = out
  }
  return merged
}

function baseOf(s: Snapshot): Base {
  const b: Base = {}
  for (const t of TABLES) b[t] = Object.fromEntries((s[t] ?? []).map((r) => [idOf(t, r), hash(r)]))
  return b
}

function sameBase(a: Base, b: Base) {
  for (const t of TABLES) {
    const x = a[t] ?? {}
    const y = b[t] ?? {}
    const kx = Object.keys(x)
    if (kx.length !== Object.keys(y).length) return false
    for (const k of kx) if (x[k] !== y[k]) return false
  }
  return true
}

let applying = false

async function applyLocal(merged: Snapshot) {
  applying = true
  try {
    await db.transaction('rw', TABLES.map((t) => db.table(t)), async () => {
      for (const t of TABLES) {
        const table = db.table(t)
        const want = new Map(merged[t].map((r) => [idOf(t, r), r]))
        const have = (await table.toArray()) as Row[]
        const del = have.filter((r) => !want.has(idOf(t, r)) && !(t === 'meta' && LOCAL_META.test(String(r.key)))).map((r) => idOf(t, r))
        if (del.length) await table.bulkDelete(del)
        const haveHash = new Map(have.map((r) => [idOf(t, r), hash(r)]))
        const put = merged[t].filter((r) => haveHash.get(idOf(t, r)) !== hash(r))
        if (put.length) await table.bulkPut(put)
      }
    })
  } finally {
    applying = false
  }
}

/* ---------------- network ---------------- */

export interface SyncResult {
  pulled: number
  pushed: boolean
  version: number
}

let running: Promise<SyncResult> | null = null

/** `join`: refuse to create a new cloud space (protects against a mistyped key). */
export function syncNow(opts: { join?: boolean } = {}): Promise<SyncResult> {
  if (!running) running = doSync(opts.join).finally(() => (running = null))
  return running
}

async function doSync(join = false): Promise<SyncResult> {
  const key = useSettings.getState().syncKey
  if (!key) throw new Error('还没有设置同步密钥')
  const id = await syncId(key)
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch(ENDPOINT + id, { cache: 'no-store' })
    let version = 0
    let remote: Snapshot = {} as Snapshot
    if (res.ok) {
      version = Number(res.headers.get('x-sync-version') ?? 1)
      remote = await decrypt(key, new Uint8Array(await res.arrayBuffer()))
    } else if (res.status === 404) {
      if (join) throw new Error('云端没有找到这个同步密钥的数据，请检查密钥是否输入正确')
    } else throw new Error(`同步服务暂时不可用（${res.status}）`)

    const base = await getMeta<Base>('sync.base', {})
    const local = await localSnapshot()
    const merged = mergeSnapshots(local, remote, base)
    const before = baseOf(local)
    const after = baseOf(merged)
    let pulled = 0
    for (const t of TABLES) for (const [k, h] of Object.entries(after[t])) if (before[t][k] !== h) pulled++
    for (const t of TABLES) for (const k of Object.keys(before[t])) if (!(k in after[t])) pulled++
    await applyLocal(merged)

    const remoteSame = res.ok && sameBase(baseOf(remote), after)
    if (remoteSame) {
      await setMeta('sync.base', after)
      useSettings.getState().set({ syncLastAt: Date.now(), syncVersion: version })
      return { pulled, pushed: false, version }
    }
    const put = await fetch(ENDPOINT + id, { method: 'PUT', headers: { 'x-sync-base': String(version) }, body: (await encrypt(key, merged)) as BodyInit })
    if (put.status === 409) continue // someone else pushed meanwhile — pull, merge again
    if (!put.ok) throw new Error(put.status === 413 ? '数据太大，无法同步' : `上传失败（${put.status}）`)
    const { version: v } = await put.json()
    await setMeta('sync.base', after)
    useSettings.getState().set({ syncLastAt: Date.now(), syncVersion: v })
    return { pulled, pushed: true, version: v }
  }
  throw new Error('同步冲突过多，请稍后再试')
}

/** Remove the encrypted copy from the server and forget the key on this device. */
export async function deleteCloudCopy() {
  const key = useSettings.getState().syncKey
  if (!key) return
  await fetch(ENDPOINT + (await syncId(key)), { method: 'DELETE' })
  await disableSync()
}

export async function disableSync() {
  useSettings.getState().set({ syncKey: '', syncLastAt: 0, syncVersion: 0 })
  await db.meta.delete('sync.base')
}

/* ---------------- auto sync ---------------- */

let dirtyTimer: ReturnType<typeof setTimeout> | undefined
const listeners = new Set<(s: { state: 'idle' | 'syncing' | 'error'; error?: string }) => void>()
export function onSyncState(fn: (s: { state: 'idle' | 'syncing' | 'error'; error?: string }) => void) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}
function emit(s: { state: 'idle' | 'syncing' | 'error'; error?: string }) {
  listeners.forEach((f) => f(s))
}

export async function autoSync() {
  if (!useSettings.getState().syncKey || !navigator.onLine) return
  emit({ state: 'syncing' })
  try {
    await syncNow()
    emit({ state: 'idle' })
  } catch (e) {
    emit({ state: 'error', error: (e as Error).message })
  }
}

function markDirty() {
  if (applying || !useSettings.getState().syncKey) return
  clearTimeout(dirtyTimer)
  dirtyTimer = setTimeout(autoSync, 6000)
}

export function startAutoSync() {
  for (const t of TABLES) {
    const table = db.table(t)
    if (t === 'meta') {
      // device-local meta (sync base, insights cache, backup state) must not trigger a sync
      table.hook('creating', (_pk, obj) => void (!LOCAL_META.test(String((obj as Row).key)) && markDirty()))
      table.hook('updating', (_m, pk) => void (!LOCAL_META.test(String(pk)) && markDirty()))
      table.hook('deleting', (pk) => void (!LOCAL_META.test(String(pk)) && markDirty()))
    } else {
      table.hook('creating', () => void markDirty())
      table.hook('updating', () => void markDirty())
      table.hook('deleting', () => void markDirty())
    }
  }
  autoSync()
  const iv = setInterval(() => document.visibilityState === 'visible' && autoSync(), 3 * 60_000)
  const vis = () => document.visibilityState === 'visible' && autoSync()
  document.addEventListener('visibilitychange', vis)
  window.addEventListener('online', autoSync)
  return () => {
    clearInterval(iv)
    document.removeEventListener('visibilitychange', vis)
    window.removeEventListener('online', autoSync)
  }
}
