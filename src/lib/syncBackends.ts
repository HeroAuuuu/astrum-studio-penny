/**
 * Storage backends for encrypted sync. Every backend stores ONE opaque blob and offers
 * optimistic concurrency (a version string that must match on write).
 */
import { useSettings } from '../store/settings'

export interface Remote {
  data: Uint8Array | null
  /** '' when nothing is stored yet */
  version: string
}

export class ConflictError extends Error {}
/** The backend asked us to wait (quota or too frequent). */
export class PauseError extends Error {
  until: number
  constructor(msg: string, until: number) {
    super(msg)
    this.until = until
  }
}

/** Official sync refused to write: no active membership. */
export class MembershipError extends Error {}

export interface Backend {
  get(): Promise<Remote>
  put(data: Uint8Array, base: string): Promise<string>
  remove(): Promise<void>
}

export type BackendId = 'official' | 'jianguoyun' | 'webdav' | 'gist'

export const BACKENDS: { id: BackendId; name: string; desc: string }[] = [
  { id: 'official', name: '官方云同步', desc: '会员专享，开箱即用、免配置' },
  { id: 'jianguoyun', name: '坚果云', desc: '用你自己的坚果云空间（WebDAV）' },
  { id: 'gist', name: 'GitHub Gist', desc: '存到你 GitHub 账号的私密 Gist' },
  { id: 'webdav', name: '其他 WebDAV', desc: 'Nextcloud 等，需服务器允许跨域' },
]

const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
const digest = async (data: Uint8Array) => 'sha:' + hex(await crypto.subtle.digest('SHA-256', data as BufferSource)).slice(0, 24)
const tomorrowUTC = () => {
  const d = new Date()
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1)
}

/* ---------------- official (Cloudflare KV via /api/sync) ---------------- */

function recordUsage(h: Headers, bytes?: number) {
  const n = (k: string) => Number(h.get(k) ?? NaN)
  if (Number.isNaN(n('x-sync-max-bytes'))) return
  const del = h.get('x-sync-delete-at')
  useSettings.getState().set({
    syncUsage: {
      bytes: bytes ?? n('x-sync-bytes'),
      maxBytes: n('x-sync-max-bytes'),
      writes: n('x-sync-writes') || 0,
      maxWrites: n('x-sync-max-writes'),
      deleteAt: del === null || del === '' ? null : Number(del),
      at: Date.now(),
    },
  })
}

export function officialBackend(id: string): Backend {
  const url = '/api/sync/' + id
  const auth = (): Record<string, string> => {
    const t = useSettings.getState().licenseToken
    return t ? { authorization: 'Bearer ' + t } : {}
  }
  return {
    async get() {
      const res = await fetch(url, { cache: 'no-store', headers: auth() })
      if (res.ok || res.status === 404) recordUsage(res.headers, res.status === 404 ? 0 : undefined)
      if (res.status === 404) return { data: null, version: '' }
      if (res.status === 429) throw new PauseError('请求过于频繁，稍后自动重试', Date.now() + 60_000)
      if (!res.ok) throw new Error(`同步服务暂时不可用（${res.status}）`)
      return { data: new Uint8Array(await res.arrayBuffer()), version: res.headers.get('x-sync-version') ?? '1' }
    },
    async put(data, base) {
      const res = await fetch(url, { method: 'PUT', headers: { 'x-sync-base': base || '0', ...auth() }, body: data as BodyInit })
      if (res.status === 409) throw new ConflictError('conflict')
      const j = await res.json().catch(() => ({}))
      if (res.status === 402) throw new MembershipError(j.message || '官方云同步是会员功能')
      if (res.ok && j.usage) useSettings.getState().set({ syncUsage: { ...j.usage, at: Date.now() } })
      if (res.status === 429) {
        const until = j.error === 'daily-quota' ? tomorrowUTC() : Date.now() + (Number(j.retryAfter) || 10) * 1000
        throw new PauseError(j.message || '同步太频繁，稍后自动重试', until)
      }
      if (!res.ok) throw new Error(j.message || `上传失败（${res.status}）`)
      return String(j.version)
    },
    async remove() {
      await fetch(url, { method: 'DELETE' })
    },
  }
}

/* ---------------- WebDAV (坚果云 through our narrow relay, others direct) ---------------- */

export const JIANGUOYUN_URL = 'https://dav.jianguoyun.com/dav/Penny/'

function basic(user: string, pass: string) {
  const bytes = new TextEncoder().encode(`${user}:${pass}`)
  return 'Basic ' + btoa(String.fromCharCode(...bytes))
}

export function webdavBackend(cfg: { url: string; user: string; pass: string }, relay: boolean): Backend {
  const folder = cfg.url.endsWith('/') ? cfg.url : cfg.url + '/'
  const file = folder + 'penny-sync.bin'
  const call = (method: string, target: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers)
    headers.set('authorization', basic(cfg.user, cfg.pass))
    const u = relay ? '/api/dav?u=' + encodeURIComponent(target) : target
    return fetch(u, { ...init, method, headers, cache: 'no-store' }).catch(() => {
      throw new Error(relay ? '无法连接坚果云' : '无法连接 WebDAV 服务器（请确认地址正确并允许跨域访问）')
    })
  }
  const check = (res: Response) => {
    if (res.status === 401 || res.status === 403) throw new Error('WebDAV 账号或应用密码不正确')
    if (res.status === 429) throw new PauseError('请求过于频繁，稍后自动重试', Date.now() + 60_000)
  }
  return {
    async get() {
      const res = await call('GET', file)
      check(res)
      if (res.status === 404) return { data: null, version: '' }
      if (!res.ok) throw new Error(`读取 WebDAV 失败（${res.status}）`)
      const data = new Uint8Array(await res.arrayBuffer())
      return { data, version: res.headers.get('etag') || (await digest(data)) }
    },
    async put(data, base) {
      const headers: Record<string, string> = { 'content-type': 'application/octet-stream' }
      if (!base) headers['if-none-match'] = '*'
      else if (base.startsWith('sha:')) {
        // server gives no ETag: compare content hashes right before writing
        const cur = await this.get()
        if (cur.version !== base) throw new ConflictError('conflict')
      } else headers['if-match'] = base
      let res = await call('PUT', file, { headers, body: data as BodyInit })
      if (res.status === 409 || res.status === 404) {
        await call('MKCOL', folder) // folder missing on first upload
        res = await call('PUT', file, { headers, body: data as BodyInit })
      }
      check(res)
      if (res.status === 412) throw new ConflictError('conflict')
      if (!res.ok) throw new Error(`写入 WebDAV 失败（${res.status}）`)
      return res.headers.get('etag') || (await this.get()).version
    },
    async remove() {
      await call('DELETE', file)
    },
  }
}

/* ---------------- GitHub Gist ---------------- */

const GIST_DESC = 'Penny 记账同步数据（端到端加密，请勿手动修改）'
const GIST_FILE = 'penny-sync.txt'

export function gistBackend(cfg: { token: string; gistId?: string }, saveId: (id: string) => void): Backend {
  let gistId = cfg.gistId || ''
  const api = async (path: string, init: RequestInit = {}) => {
    const res = await fetch('https://api.github.com' + path, {
      ...init,
      cache: 'no-store',
      headers: { authorization: `Bearer ${cfg.token}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', ...(init.headers || {}) },
    }).catch(() => {
      throw new Error('无法连接 GitHub')
    })
    if (res.status === 401) throw new Error('GitHub Token 无效或已过期')
    if (res.status === 403 || res.status === 429) throw new PauseError('GitHub 请求受限，稍后自动重试', Date.now() + 5 * 60_000)
    return res
  }
  const toB64 = (u: Uint8Array) => {
    let s = ''
    for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000))
    return btoa(s)
  }
  const fromB64 = (s: string) => Uint8Array.from(atob(s.trim()), (c) => c.charCodeAt(0))

  async function find() {
    if (gistId) return gistId
    for (let page = 1; page <= 5; page++) {
      const res = await api(`/gists?per_page=100&page=${page}`)
      if (!res.ok) throw new Error(`读取 Gist 列表失败（${res.status}）`)
      const list = (await res.json()) as { id: string; description: string; files: Record<string, unknown> }[]
      const hit = list.find((g) => g.description === GIST_DESC && GIST_FILE in g.files)
      if (hit) {
        gistId = hit.id
        saveId(gistId)
        return gistId
      }
      if (list.length < 100) break
    }
    return ''
  }
  async function read() {
    const id = await find()
    if (!id) return { data: null, version: '' }
    const res = await api(`/gists/${id}`)
    if (res.status === 404) {
      gistId = ''
      saveId('')
      return { data: null, version: '' }
    }
    if (!res.ok) throw new Error(`读取 Gist 失败（${res.status}）`)
    const g = await res.json()
    const f = g.files?.[GIST_FILE]
    if (!f) return { data: null, version: '' }
    const content: string = f.truncated ? await (await fetch(f.raw_url, { cache: 'no-store' })).text() : f.content
    return { data: fromB64(content), version: String(g.history?.[0]?.version ?? g.updated_at) }
  }
  return {
    get: read,
    async put(data, base) {
      const body = { files: { [GIST_FILE]: { content: toB64(data) } } }
      if (!gistId && !(await find())) {
        const res = await api('/gists', { method: 'POST', body: JSON.stringify({ description: GIST_DESC, public: false, ...body }) })
        if (!res.ok) throw new Error(`创建 Gist 失败（${res.status}），请确认 Token 有 gist 权限`)
        const g = await res.json()
        gistId = g.id
        saveId(gistId)
        return String(g.history?.[0]?.version ?? g.updated_at)
      }
      const cur = await read()
      if (cur.version !== base) throw new ConflictError('conflict')
      const res = await api(`/gists/${gistId}`, { method: 'PATCH', body: JSON.stringify(body) })
      if (!res.ok) throw new Error(`写入 Gist 失败（${res.status}）`)
      const g = await res.json()
      return String(g.history?.[0]?.version ?? g.updated_at)
    },
    async remove() {
      if (await find()) await api(`/gists/${gistId}`, { method: 'DELETE' })
      saveId('')
    },
  }
}
