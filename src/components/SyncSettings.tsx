import clsx from 'clsx'
import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Copy, Crown, ExternalLink, Eye, EyeOff, RefreshCw, ShieldCheck, Smartphone, X } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { Button, Field, Input, Switch } from './ui'
import { Sheet, confirmDialog, toast } from './ui/overlay'
import { Section } from './SettingsParts'
import { useSettings, type LicenseInfo, type SyncUsage } from '../store/settings'
import { db } from '../lib/db'
import { setSyncApiKeys, setSyncPrefs, syncedKeyCount } from '../lib/prefsSync'
import { dayjs } from '../lib/format'
import { deleteCloudCopy, disableSync, generateSyncKey, normalizeSyncKey, onSyncState, syncNow, type SyncResult } from '../lib/sync'
import { BACKENDS, JIANGUOYUN_URL, type BackendId } from '../lib/syncBackends'
import {
  activate, checkPendingPurchase, getConfig, isPro, pendingPurchase, redeemOrder, refreshLicense, removeDevice,
  resetDevices, signOutLicense, startPurchase, type LicenseConfig,
} from '../lib/license'

const size = (n: number) =>
  n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)} KB` : `${(n / 1024 / 1024).toFixed(1).replace(/\.0$/, '')} MB`
const records = (n: number) => (n >= 100_000 ? '10 万笔以上' : n >= 10_000 ? `${(n / 10_000).toFixed(1).replace(/\.0$/, '')} 万笔` : `${n} 笔`)
/** Membership lives on its own settings page. */
function useGoPro() {
  const nav = useNavigate()
  return () => nav('/settings/pro')
}
const syncedText = (r: SyncResult) => (r.readOnly ? (r.pulled ? `已下载云端数据，合并了 ${r.pulled} 条（会员未开通，未上传）` : '已是最新（会员未开通，暂停上传）') : r.pulled ? `同步完成，合并了 ${r.pulled} 条记录` : '已同步')

function useLicenseConfig() {
  const [cfg, setCfg] = useState<LicenseConfig | null>(null)
  useEffect(() => {
    getConfig().then(setCfg).catch(() => setCfg(null))
  }, [])
  return cfg
}

/* ====================================================================== */
/*                                 Sync                                   */
/* ====================================================================== */

export function SyncSection() {
  const goPro = useGoPro()
  const s = useSettings()
  const cfg = useLicenseConfig()
  const pro = isPro(s)
  const [busy, setBusy] = useState(false)
  const [joinOpen, setJoinOpen] = useState(false)
  const [newKey, setNewKey] = useState<string | null>(null)
  const [input, setInput] = useState('')
  const [reveal, setReveal] = useState(false)
  const [state, setState] = useState<{ state: string; error?: string }>({ state: 'idle' })
  useEffect(() => {
    const off = onSyncState(setState)
    return () => void off()
  }, [])

  const backend = s.syncBackend
  const ready =
    backend === 'official' ? true : backend === 'gist' ? !!s.syncGist.token.trim() : !!(s.syncDav.user.trim() && s.syncDav.pass.trim() && (backend === 'jianguoyun' || s.syncDav.url.trim()))

  async function run(fn: () => Promise<unknown>, ok?: string) {
    setBusy(true)
    try {
      await fn()
      if (ok) toast.success(ok)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function start(key: string, join = false) {
    s.set({ syncKey: key, syncPausedUntil: 0, syncPauseReason: '' })
    await run(async () => {
      try {
        const r = await syncNow({ join })
        toast.success(r.readOnly || r.pulled ? syncedText(r) : '同步已开启')
      } catch (e) {
        useSettings.getState().set({ syncKey: '' })
        throw e
      }
    })
  }

  const locked = backend === 'official' && !pro && !cfg?.limits.freeSync
  const paused = s.syncPausedUntil > Date.now()
  const statusText = state.state === 'syncing' ? '正在同步…' : locked ? '仅可下载' : paused || state.state === 'error' ? '同步暂停' : '同步已开启'
  const detail = locked
    ? `会员未开通或已到期，已暂停上传${s.syncLastAt ? ` · 上次检查 ${dayjs(s.syncLastAt).fromNow()}` : ''}`
    : paused
      ? s.syncPauseReason
      : state.error ?? (s.syncLastAt ? `上次同步 ${dayjs(s.syncLastAt).fromNow()}` : '尚未同步')
  const backendName = BACKENDS.find((b) => b.id === backend)?.name

  return (
    <Section
      id="sync"
      icon={RefreshCw}
      title="多设备同步"
      desc={
        <>
          端到端加密：数据在你的设备上加密后才离开设备，无论存在哪里都只是无法解读的密文。设置可以一起同步，API Key 需要单独开启，AI 对话不同步。{' '}
          <Link to="/security#sync" className="text-accent">
            加密细节
          </Link>
        </>
      }
    >
      {s.syncKey ? (
        <div className="space-y-3">
          <div className="flex items-center gap-3 rounded-xl bg-surface-2 px-3.5 py-3">
            <span className={clsx('size-2 shrink-0 rounded-full', locked || paused || state.state === 'error' ? 'bg-warn' : state.state === 'syncing' ? 'bg-muted' : 'bg-income')} />
            <div className="min-w-0 flex-1 text-[13px]">
              <div className="font-medium">
                {statusText} <span className="font-normal text-muted">· {backendName}</span>
              </div>
              <div className="text-[12px] leading-snug text-muted">{detail}</div>
            </div>
            <Button size="sm" variant="secondary" loading={busy} onClick={() => run(async () => toast.success(syncedText(await syncNow())))}>
              {!busy && <RefreshCw className="size-4" />} 同步
            </Button>
          </div>
          {backend === 'official' &&
            (locked ? (
              <ReadOnlyPanel
                usage={s.syncUsage}
                graceDays={cfg?.limits.graceDays ?? 30}
                onSwitch={async () => {
                  if (!(await confirmDialog({ title: '改用坚果云或 GitHub？', detail: '会在这台设备停用官方同步（本机数据完整保留），然后选择新的存储方式重新开启同步，本机数据会全部上传过去。' }))) return
                  await disableSync()
                  useSettings.getState().set({ syncBackend: 'jianguoyun' })
                }}
              />
            ) : pro ? (
              <CloudUsage usage={s.syncUsage} lic={s.license} graceDays={cfg?.limits.graceDays ?? 30} />
            ) : null)}
          <SyncScope />
          <Field label="同步密钥" hint="在其他设备输入它即可加入同步">
            <div className="flex gap-2">
              <Input readOnly value={reveal ? s.syncKey : s.syncKey.replace(/[^-]/g, '•')} className="font-mono text-[13px]" />
              <Button variant="secondary" size="icon" onClick={() => setReveal((v) => !v)} aria-label="显示密钥">
                {reveal ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </Button>
              <Button variant="secondary" size="icon" onClick={() => navigator.clipboard.writeText(s.syncKey).then(() => toast.success('已复制同步密钥'))} aria-label="复制密钥">
                <Copy className="size-4" />
              </Button>
            </div>
          </Field>
          <p className="text-[12px] leading-relaxed text-muted">
            同步密钥是解密数据的唯一凭证，丢失后无法找回云端数据（本机数据不受影响）。其他设备需要选择同样的存储方式{backend === 'official' ? '' : '、填写同样的账号'}，再输入这个密钥。
          </p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="ghost" onClick={async () => (await confirmDialog({ title: '在这台设备停用同步？', detail: '本机数据和云端数据都会保留，其他设备不受影响。' })) && run(disableSync, '已停用同步')}>
              在此设备停用
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="text-expense"
              onClick={async () =>
                (await confirmDialog({ title: '删除云端数据？', detail: `会删除${backendName}里的加密同步文件，并在这台设备停用同步。所有设备的本地数据都不受影响。`, danger: true, okText: '删除' })) &&
                run(deleteCloudCopy, '云端数据已删除')
              }
            >
              删除云端数据
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            {BACKENDS.map((b) => (
              <button
                key={b.id}
                onClick={() => s.set({ syncBackend: b.id as BackendId })}
                className={clsx('rounded-xl border p-3 text-left transition', backend === b.id ? 'border-fg ring-1 ring-fg' : 'border-line hover:border-line-strong')}
              >
                <div className="text-[13.5px] font-medium">{b.name}</div>
                <div className="mt-0.5 text-[11.5px] leading-snug text-muted">{b.desc}</div>
              </button>
            ))}
          </div>

          {backend === 'official' &&
            (locked ? (
              <div className="rounded-xl border border-line px-3.5 py-3 text-[12.5px] leading-relaxed text-fg-2">
                <div className="font-medium text-fg">官方云同步是会员功能</div>
                <p className="mt-1">
                  {cfg ? `${size(cfg.limits.pro.maxBytes)} 端到端加密云端空间，每天 ${cfg.limits.pro.dailyWrites} 次同步，` : ''}免配置，多台设备自动保持一致。
                </p>
                <p className="mt-1 text-muted">不开会员也能同步：选坚果云或 GitHub，用你自己的存储空间，完全免费。会员到期后，也可以用「加入已有同步」把云端数据下载到这台设备。</p>
                <Button size="sm" variant="primary" className="mt-2.5" onClick={goPro}>
                  <Crown className="size-4" /> 开通会员
                </Button>
              </div>
            ) : (
              cfg && (
                <p className="text-[12px] leading-relaxed text-muted">
                  会员云端空间 {size(cfg.limits.pro.maxBytes)}，每天 {cfg.limits.pro.dailyWrites} 次同步。
                </p>
              )
            ))}
          {(backend === 'jianguoyun' || backend === 'webdav') && (
            <div className="space-y-3 rounded-xl bg-surface-2/60 p-3.5">
              {backend === 'jianguoyun' ? (
                <p className="text-[12px] leading-relaxed text-fg-2">
                  在坚果云网页版「账户信息 › 安全选项 › 第三方应用管理」添加应用，得到<b>应用密码</b>（不是登录密码）。数据会保存在你坚果云的「Penny」文件夹。坚果云不允许网页直连，请求会经过本站中转（只转发、不保存，且内容已加密）。
                </p>
              ) : (
                <Field label="WebDAV 文件夹地址">
                  <Input value={s.syncDav.url} onChange={(e) => s.set({ syncDav: { ...s.syncDav, url: e.target.value } })} placeholder="https://cloud.example.com/remote.php/dav/files/me/Penny/" spellCheck={false} className="font-mono text-[13px]" />
                </Field>
              )}
              <Field label={backend === 'jianguoyun' ? '坚果云账号（邮箱）' : '用户名'}>
                <Input value={s.syncDav.user} onChange={(e) => s.set({ syncDav: { ...s.syncDav, user: e.target.value } })} autoComplete="off" spellCheck={false} />
              </Field>
              <Field label={backend === 'jianguoyun' ? '应用密码' : '密码'}>
                <Input type="password" value={s.syncDav.pass} onChange={(e) => s.set({ syncDav: { ...s.syncDav, pass: e.target.value } })} autoComplete="off" />
              </Field>
              {backend === 'jianguoyun' && <p className="text-[11.5px] text-muted">文件位置：{JIANGUOYUN_URL}penny-sync.bin</p>}
            </div>
          )}
          {backend === 'gist' && (
            <div className="space-y-3 rounded-xl bg-surface-2/60 p-3.5">
              <p className="text-[12px] leading-relaxed text-fg-2">
                在 GitHub「Settings › Developer settings › Personal access tokens」创建一个只勾选 <b>gist</b> 权限的 Token。数据会存成你账号下的一个私密 Gist。国内网络访问 GitHub 偶尔不稳定。
              </p>
              <Field label="GitHub Token">
                <Input type="password" value={s.syncGist.token} onChange={(e) => s.set({ syncGist: { token: e.target.value.trim() } })} placeholder="ghp_… 或 github_pat_…" autoComplete="off" spellCheck={false} className="font-mono text-[13px]" />
              </Field>
              <a href="https://github.com/settings/tokens/new?scopes=gist&description=Penny%20sync" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[12px] text-accent">
                一键创建 Token <ExternalLink className="size-3" />
              </a>
            </div>
          )}

          <SyncScope />

          <div className="grid gap-2 sm:grid-cols-2">
            <Button variant="primary" disabled={!ready || locked} onClick={() => setNewKey(generateSyncKey())}>
              第一台设备：开启同步
            </Button>
            <Button disabled={!ready} onClick={() => setJoinOpen(true)}>
              {locked ? '下载已有云端数据' : '加入已有同步'}
            </Button>
          </div>
          <p className="text-[12px] leading-relaxed text-muted">两台设备的数据会自动合并，之后改动会在半分钟内同步。账号信息只保存在本机。</p>
        </div>
      )}

      <Sheet open={!!newKey} onClose={() => setNewKey(null)} title="你的同步密钥">
        {newKey && (
          <div className="space-y-4">
            <div className="break-all rounded-xl bg-surface-2 p-4 text-center font-mono text-[17px] font-semibold tracking-wide">{newKey}</div>
            <p className="text-[13px] leading-relaxed text-fg-2">把它保存到安全的地方（例如密码管理器）。在其他设备选择同样的存储方式后，用「加入已有同步」输入它。密钥只保存在你的设备上，丢失后无法找回云端数据。</p>
            <div className="flex gap-2">
              <Button className="flex-1" onClick={() => navigator.clipboard.writeText(newKey).then(() => toast.success('已复制'))}>
                <Copy className="size-4" /> 复制
              </Button>
              <Button
                variant="primary"
                className="flex-1"
                loading={busy}
                onClick={async () => {
                  await start(newKey)
                  setNewKey(null)
                }}
              >
                我已保存，开启
              </Button>
            </div>
          </div>
        )}
      </Sheet>

      <Sheet open={joinOpen} onClose={() => setJoinOpen(false)} title="加入已有同步">
        <div className="space-y-4">
          <Field label="同步密钥">
            <Input autoFocus value={input} onChange={(e) => setInput(e.target.value)} placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX" className="font-mono text-[13px]" spellCheck={false} autoComplete="off" />
          </Field>
          <p className="text-[12px] leading-relaxed text-muted">本机已有的数据会和云端合并，不会丢失。分类、预算等设置以云端为准。</p>
          <Button
            variant="primary"
            size="lg"
            className="w-full"
            loading={busy}
            onClick={async () => {
              const k = normalizeSyncKey(input)
              if (!k) return toast.error('同步密钥格式不正确')
              await start(k, true)
              if (useSettings.getState().syncKey) {
                setJoinOpen(false)
                setInput('')
              }
            }}
          >
            加入
          </Button>
        </div>
      </Sheet>
    </Section>
  )
}

/** What travels with the sync besides the ledger: settings (on by default) and API keys (opt-in). */
function SyncScope() {
  const syncPrefs = useSettings((s) => s.syncPrefs)
  const syncApiKeys = useSettings((s) => s.syncApiKeys)
  const keyCount = useLiveQuery(() => syncedKeyCount(), [], 0)
  return (
    <div className="rounded-xl border border-line px-3.5 py-1">
      <div className="flex items-start gap-3 py-2.5">
        <div className="min-w-0 flex-1">
          <div className="text-[13.5px] font-medium">同步设置</div>
          <div className="mt-0.5 text-[12px] leading-snug text-muted">昵称、账期起始日、默认账户、主题色、AI 服务商与模型、AI 风格。深浅色、记账提醒、隐藏金额每台设备单独设置。</div>
        </div>
        <Switch checked={syncPrefs} onChange={(v) => setSyncPrefs(v).catch((e) => toast.error((e as Error).message))} label="同步设置" />
      </div>
      <div className="flex items-start gap-3 border-t border-line py-2.5">
        <div className="min-w-0 flex-1">
          <div className="text-[13.5px] font-medium">同步 AI 的 API Key</div>
          <div className="mt-0.5 text-[12px] leading-snug text-muted">
            和账本一样加密后同步，服务器看不到。换设备不用重新填 Key；公用电脑上不建议开启。
            {!syncApiKeys && keyCount > 0 && <span className="text-fg-2"> 其他设备已同步了 {keyCount} 个 Key，开启即可直接使用。</span>}
          </div>
        </div>
        <Switch
          checked={syncApiKeys}
          onChange={async (v) => {
            if (!v && keyCount > 0 && !(await confirmDialog({ title: '停止同步 API Key？', detail: '会从同步数据里删除已同步的 Key，其他设备下次同步后也不再收到。各设备本机已经保存的 Key 不受影响。', okText: '停止同步' }))) return
            await setSyncApiKeys(v).catch((e) => toast.error((e as Error).message))
            toast.success(v ? 'API Key 将随同步加密传到你的其他设备' : '已停止同步 API Key')
          }}
          label="同步 AI 的 API Key"
        />
      </div>
    </div>
  )
}

function CloudUsage({ usage, lic, graceDays }: { usage: SyncUsage | null; lic: LicenseInfo | null; graceDays: number }) {
  const txs = useLiveQuery(() => db.transactions.count(), [], 0)
  if (!usage) return <p className="text-[12px] text-muted">同步一次后显示云端空间用量。</p>
  const pct = Math.min(100, (usage.bytes / usage.maxBytes) * 100)
  const left = Math.max(0, usage.maxBytes - usage.bytes)
  // rough capacity estimate from the current ledger (encrypted + compressed size per transaction)
  const more = txs > 20 && usage.bytes > 0 ? Math.floor(left / (usage.bytes / txs)) : 0
  const daysLeft = lic?.expiresAt ? Math.ceil((lic.expiresAt - Date.now()) / 86_400_000) : null
  return (
    <div className="rounded-xl border border-line px-3.5 py-3">
      <div className="flex items-baseline justify-between gap-2 text-[13px]">
        <span className="font-medium">云端空间</span>
        <span className="num text-muted">
          {size(usage.bytes)} / {size(usage.maxBytes)}
        </span>
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-2">
        <div className={clsx('h-full rounded-full transition-[width]', pct > 90 ? 'bg-expense' : pct > 70 ? 'bg-warn' : 'bg-fg')} style={{ width: `${usage.bytes ? Math.max(pct, 1.5) : 0}%` }} />
      </div>
      <div className="mt-2 flex flex-wrap justify-between gap-x-3 gap-y-0.5 text-[12px] text-muted">
        <span>
          剩余 {size(left)}
          {more ? `，按现在的记账量约还能存 ${records(more)}` : ''}
        </span>
        <span className="num">
          今日同步 {usage.writes} / {usage.maxWrites} 次
        </span>
      </div>
      {daysLeft !== null && (
        <p className={clsx('mt-2 text-[12px] leading-relaxed', daysLeft <= 7 ? 'text-fg-2' : 'text-muted')}>
          {daysLeft <= 7 ? `会员还剩 ${Math.max(0, daysLeft)} 天到期。` : ''}到期后云端副本会保留 {graceDays} 天（可下载、不能上传），之后自动删除；本机数据不受影响。提前续费会在到期日基础上顺延。
        </p>
      )}
    </div>
  )
}

function ReadOnlyPanel({ usage, graceDays, onSwitch }: { usage: SyncUsage | null; graceDays: number; onSwitch: () => void }) {
  const goPro = useGoPro()
  const del = usage?.deleteAt
  const keep =
    del === 0 ? '' : del ? (del > Date.now() ? `云端加密副本保留到 ${dayjs(del).format('YYYY年M月D日')}，之后自动删除。` : '云端副本已过保留期，被自动删除了。') : `云端副本会在会员到期 ${graceDays} 天后自动删除。`
  return (
    <div className="rounded-xl border border-line px-3.5 py-3 text-[12.5px] leading-relaxed text-fg-2">
      <div className="font-medium text-fg">会员未开通或已到期，官方云同步已暂停上传</div>
      <p className="mt-1">
        {keep}在此之前，任何设备都能用同步密钥把它下载下来。本机数据始终完整保留；续费后自动恢复同步，这段时间的改动也会一并上传。
      </p>
      <div className="mt-2.5 flex flex-wrap gap-2">
        <Button size="sm" variant="primary" onClick={goPro}>
          <Crown className="size-4" /> 续费会员
        </Button>
        <Button size="sm" variant="secondary" onClick={onSwitch}>
          改用坚果云 / GitHub（免费）
        </Button>
      </div>
    </div>
  )
}

/* ====================================================================== */
/*                              Membership                                */
/* ====================================================================== */

export function MembershipSection() {
  const s = useSettings()
  const cfg = useLicenseConfig()
  const pro = isPro(s)
  const lic = s.license
  const [code, setCode] = useState('')
  const [orderNo, setOrderNo] = useState('')
  const [busy, setBusy] = useState('')
  const [waiting, setWaiting] = useState(() => !!pendingPurchase())
  const [manual, setManual] = useState(false)
  const [resetOpen, setResetOpen] = useState(false)

  useEffect(() => {
    refreshLicense(true).catch(() => {})
  }, [])

  // while a purchase is pending, poll for the code a little
  useEffect(() => {
    if (!waiting) return
    const t = setInterval(async () => {
      const r = await checkPendingPurchase().catch(() => null)
      if (r) {
        setWaiting(false)
        done(r.license)
      }
    }, 5000)
    return () => clearInterval(t)
  }, [waiting])

  async function run(key: string, fn: () => Promise<unknown>, ok?: string) {
    setBusy(key)
    try {
      await fn()
      if (ok) toast.success(ok)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy('')
    }
  }

  const me = lic?.device
  const done = (l: { renewed?: boolean; expiresAt: number }) => toast.success(l.renewed ? `已续费，有效期顺延至 ${dayjs(l.expiresAt).format('YYYY年M月D日')}` : '会员已激活')
  const buyArea = (
    <>
          {cfg?.purchase && cfg.plans.length > 0 ? (
            <>
              <div className="grid gap-2 sm:grid-cols-2">
                {cfg.plans.map((p) => (
                  <button
                    key={p.id}
                    onClick={() => {
                      if (startPurchase(p)) setWaiting(true)
                      else setManual(true)
                    }}
                    className="rounded-xl border border-line p-3.5 text-left transition hover:border-fg"
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-[14px] font-semibold">{p.name}</span>
                      <span className="num text-[14px] font-semibold">{p.price}</span>
                    </div>
                    <div className="mt-0.5 text-[12px] text-muted">{p.desc || (p.days ? `${p.days} 天` : '永久有效')} · 在爱发电付款</div>
                  </button>
                ))}
              </div>
              {manual && !waiting && (
                <div className="rounded-xl border border-line px-3.5 py-3 text-[12.5px] leading-relaxed text-fg-2">
                  {cfg.delivery
                    ? '付款后，爱发电会在订单详情（和私信）里给你卡密，复制回来粘贴到下面激活即可。'
                    : '在爱发电选择方案并付款后，到「我的订单」复制订单号，填到下面的「用爱发电订单号兑换」即可开通。'}
                </div>
              )}
              {waiting && (
                <div className="rounded-xl border border-line px-3.5 py-3 text-[12.5px] leading-relaxed text-fg-2">
                  付款完成后回到这里，会员会自动激活。
                  <div className="mt-2 flex gap-2">
                    <Button size="sm" variant="secondary" loading={busy === 'claim'} onClick={() => run('claim', async () => { const r = await checkPendingPurchase(); if (r) { setWaiting(false); done(r.license) } else toast.info('还没有收到付款结果，稍等几秒再试') })}>
                      我已付款
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setWaiting(false)}>
                      取消
                    </Button>
                  </div>
                </div>
              )}
            </>
          ) : (
            <p className="rounded-xl bg-surface-2 px-3.5 py-2.5 text-[12.5px] text-fg-2">{cfg ? '暂未开放在线购买，可以联系作者获取卡密。' : '会员服务暂时无法连接。'}</p>
          )}

          <Field label={pro ? '用新卡密续费' : '已有卡密'}>
            <div className="flex gap-2">
              <Input value={code} onChange={(e) => setCode(e.target.value)} placeholder="PNY-XXXXX-XXXXX-XXXXX-XXXXX" className="font-mono text-[13px]" spellCheck={false} autoComplete="off" />
              {!code && typeof navigator.clipboard?.readText === 'function' && (
                <Button
                  variant="secondary"
                  onClick={async () => {
                    const t = await navigator.clipboard.readText().catch(() => '')
                    const m = t.toUpperCase().match(/PNY(?:-?[0-9A-Z]{5}){4}/)
                    if (m) setCode(m[0])
                    else toast.info('剪贴板里没有卡密')
                  }}
                >
                  粘贴
                </Button>
              )}
              <Button variant="primary" loading={busy === 'code'} onClick={() => run('code', async () => { done(await activate(code)); setCode('') })} disabled={!code.trim()}>
                {pro ? '续费' : '激活'}
              </Button>
            </div>
          </Field>
          {cfg?.purchase && !cfg.delivery && (
            <Field label="用爱发电订单号兑换" hint="在爱发电「我的订单」里复制">
              <div className="flex gap-2">
                <Input inputMode="numeric" value={orderNo} onChange={(e) => setOrderNo(e.target.value.trim())} placeholder="订单号" className="font-mono text-[13px]" />
                <Button loading={busy === 'order'} disabled={!orderNo} onClick={() => run('order', async () => { const r = await redeemOrder(orderNo); setOrderNo(''); toast.success(`${r.license.renewed ? `已续费至 ${dayjs(r.license.expiresAt).format('YYYY年M月D日')}` : '已激活'}，卡密 ${r.code} 请妥善保存`) })}>
                  兑换
                </Button>
              </div>
            </Field>
          )}
    </>
  )
  const daysLeft = lic?.expiresAt ? Math.max(0, Math.ceil((lic.expiresAt - Date.now()) / 86_400_000)) : null
  return (
    <Section id="pro" icon={Crown} title="Penny 会员" desc="会员解锁官方云同步：端到端加密的云端空间，多台设备自动保持一致，也是对作者的支持。记账、AI、坚果云 / GitHub 同步对所有人免费。">
      {pro && lic ? (
        <div className="space-y-3">
          <Link to="/security#cloud" className="flex items-center gap-1.5 text-[12.5px] text-muted hover:text-fg">
            <ShieldCheck className="size-3.5" /> 官方云端的安全措施
          </Link>
          <div className="rounded-xl bg-hero px-4 py-3.5 text-hero-fg">
            <div className="text-[12px] text-white/60">当前方案</div>
            <div className="mt-0.5 text-[17px] font-semibold">Penny 会员</div>
            <div className="mt-1 text-[12.5px] text-white/70">{lic.expiresAt ? `有效期至 ${dayjs(lic.expiresAt).format('YYYY年M月D日')}（还剩 ${daysLeft} 天）` : '永久有效'}</div>
          </div>
          {daysLeft !== null && (
            <details className="group rounded-xl border border-line px-3.5 py-2.5" open={daysLeft <= 7}>
              <summary className="cursor-pointer list-none text-[13px] font-medium">
                续费 <span className="font-normal text-muted">· 在当前到期日基础上顺延，不浪费剩余天数</span>
              </summary>
              <div className="mt-3 space-y-3">{buyArea}</div>
            </details>
          )}
          <div>
            <div className="mb-1.5 flex items-center justify-between text-[13px]">
              <span className="font-medium">已绑定设备</span>
              <span className="text-muted">
                {lic.devices.length} / {lic.maxDevices}
              </span>
            </div>
            <ul className="space-y-1">
              {lic.devices.map((d) => (
                <li key={d.id} className="flex items-center gap-2.5 rounded-xl bg-surface-2 px-3 py-2 text-[13px]">
                  <Smartphone className="size-4 shrink-0 text-muted" />
                  <span className="min-w-0 flex-1 truncate">
                    {d.name}
                    {d.id === me && <span className="ml-1.5 text-[11.5px] text-muted">本机</span>}
                  </span>
                  <span className="text-[11.5px] text-muted">{dayjs(d.seen || d.at).fromNow()}</span>
                  {d.id !== me && (
                    <button onClick={() => run('rm' + d.id, () => removeDevice(d.id), '已解绑')} className="rounded-md p-1 text-muted hover:text-expense" aria-label="解绑这台设备">
                      <X className="size-3.5" />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="ghost" onClick={() => run('refresh', () => refreshLicense(true), '已刷新')} loading={busy === 'refresh'}>
              刷新状态
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={async () => (await confirmDialog({ title: '在这台设备退出会员？', detail: '本机将恢复为免费版，这台设备仍占用一个绑定名额，可在其他设备上解绑。' })) && signOutLicense()}
            >
              在此设备退出
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {lic?.problem && <div className="rounded-xl bg-expense-soft px-3.5 py-2.5 text-[12.5px] text-expense">{lic.problem}</div>}
          {buyArea}
          <button onClick={() => setResetOpen(true)} className="text-[12px] text-muted hover:text-fg">
            设备数已满？重置设备绑定
          </button>
        </div>
      )}

      <Sheet open={resetOpen} onClose={() => setResetOpen(false)} title="重置设备绑定">
        <ResetForm onDone={() => setResetOpen(false)} />
      </Sheet>
    </Section>
  )
}

function ResetForm({ onDone }: { onDone: () => void }) {
  const [c, setC] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <div className="space-y-4">
      <p className="text-[13px] leading-relaxed text-fg-2">换手机或清理了浏览器后，旧设备会一直占用名额。输入卡密可以解绑全部设备（每 30 天最多 3 次），然后在需要的设备上重新激活。</p>
      <Input value={c} onChange={(e) => setC(e.target.value)} placeholder="PNY-XXXXX-XXXXX-XXXXX-XXXXX" className="font-mono text-[13px]" spellCheck={false} />
      <Button
        variant="primary"
        size="lg"
        className="w-full"
        loading={busy}
        disabled={!c.trim()}
        onClick={async () => {
          setBusy(true)
          try {
            await resetDevices(c)
            await activate(c)
            toast.success('已重置，并在本机重新激活')
            onDone()
          } catch (e) {
            toast.error((e as Error).message)
          } finally {
            setBusy(false)
          }
        }}
      >
        重置并在本机激活
      </Button>
    </div>
  )
}
