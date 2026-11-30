import clsx from 'clsx'
import { useEffect, useState } from 'react'
import { Copy, Download, LogOut, RefreshCw, Search, ShieldCheck } from 'lucide-react'
import { Page, PageHeader } from '../components/Layout'
import { Badge, Button, Card, CardTitle, Field, Input, Select } from '../components/ui'
import { confirmDialog, toast } from '../components/ui/overlay'
import { dayjs } from '../lib/format'
import { download } from '../lib/io'

const KEY = 'penny-admin-key'

interface Item {
  id: string
  plan?: string
  exp: number
  days: number
  banned: boolean
  mrg?: string
  devs: number
  max: number
  note: string
  at: number
  act: number
  src: string
}

function useAdminKey() {
  const [key, setKey] = useState(() => {
    try {
      return sessionStorage.getItem(KEY) || ''
    } catch {
      return ''
    }
  })
  const save = (k: string) => {
    try {
      if (k) sessionStorage.setItem(KEY, k)
      else sessionStorage.removeItem(KEY)
    } catch {
      /* noop */
    }
    setKey(k)
  }
  return [key, save] as const
}

async function api(key: string, path: string, body?: unknown) {
  const res = await fetch('/api/admin/' + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'x-admin-key': key, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: 'no-store',
  })
  const j = await res.json().catch(() => ({}))
  if (!res.ok) throw Object.assign(new Error(j.message || `请求失败（${res.status}）`), { status: res.status })
  return j
}

const statusOf = (x: Item) => (x.banned ? 'banned' : x.mrg ? 'merged' : x.exp && x.exp < Date.now() ? 'expired' : x.act ? 'active' : 'unused')
const STATUS = { banned: ['已封禁', 'expense'], expired: ['已过期', 'warn'], active: ['使用中', 'income'], unused: ['未激活', 'neutral'], merged: ['已用于续费', 'neutral'] } as const

export default function Admin() {
  const [key, setKey] = useAdminKey()
  const [input, setInput] = useState('')
  const [stats, setStats] = useState<{ licences: number; activeLicences: number; syncSpaces: number; spaces?: { member: number; grace: number; legacy: number }; graceDays?: number } | null>(null)
  const [items, setItems] = useState<Item[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState('')
  const [form, setForm] = useState({ count: '10', days: '366', maxDevices: '3', note: '' })
  const [made, setMade] = useState<{ code: string; id: string }[]>([])
  const [lookup, setLookup] = useState('')

  async function load(reset = true) {
    try {
      const [st, list] = await Promise.all([reset ? api(key, 'stats') : Promise.resolve(stats), api(key, `list?q=${encodeURIComponent(q)}${!reset && cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`)])
      setStats(st)
      setItems((prev) => (reset ? list.items : [...prev, ...list.items]))
      setCursor(list.cursor)
    } catch (e) {
      const err = e as Error & { status?: number }
      if (err.status === 401) setKey('')
      toast.error(err.message)
    }
  }
  useEffect(() => {
    if (key) load()
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps

  const [devOpen, setDevOpen] = useState('')

  async function act(id: string, body: Record<string, unknown>, label: string, danger = false) {
    if (danger && !(await confirmDialog({ title: `${label}？`, detail: `卡密 ${id}`, danger: true, okText: label }))) return
    setBusy(id)
    try {
      await api(key, body.delete ? 'delete' : 'update', { id, ...body })
      toast.success(`已${label}`)
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy('')
    }
  }

  if (!key)
    return (
      <Page>
        <PageHeader title="会员管理" sub="仅限作者使用" />
        <Card className="mx-auto max-w-md p-6">
          <div className="mb-4 flex items-center gap-2 text-[15px] font-semibold">
            <ShieldCheck className="size-5" /> 输入管理密钥
          </div>
          <form
            className="space-y-3"
            onSubmit={async (e) => {
              e.preventDefault()
              try {
                await api(input, 'stats')
                setKey(input)
              } catch (err) {
                toast.error((err as Error).message)
              }
            }}
          >
            <Input type="password" value={input} onChange={(e) => setInput(e.target.value)} placeholder="ADMIN_KEY" autoComplete="off" />
            <Button variant="primary" className="w-full" type="submit">
              进入
            </Button>
          </form>
          <p className="mt-3 text-[12px] leading-relaxed text-muted">管理密钥是你在 Cloudflare Pages 环境变量里设置的 ADMIN_KEY，只保存在本次浏览器会话中。</p>
        </Card>
      </Page>
    )

  return (
    <Page>
      <PageHeader
        title="会员管理"
        sub="卡密、设备与同步用量"
        right={
          <>
            <Button size="sm" variant="secondary" onClick={() => load()}>
              <RefreshCw className="size-4" /> 刷新
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setKey('')}>
              <LogOut className="size-4" /> 退出
            </Button>
          </>
        }
      />
      <div className="grid grid-cols-3 gap-3">
        {[
          ['卡密总数', stats?.licences],
          ['使用中', stats?.activeLicences],
          ['官方同步空间', stats?.syncSpaces],
        ].map(([l, v]) => (
          <Card key={l as string} className="px-4 py-3.5">
            <div className="text-[12.5px] text-muted">{l}</div>
            <div className="num mt-1 text-[22px] font-bold">{v ?? '—'}</div>
          </Card>
        ))}
      </div>
      {stats?.spaces && (
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 px-1 text-[12.5px] text-muted">
          <span>会员空间 <b className="num text-fg">{stats.spaces.member}</b></span>
          <span>到期只读（{stats.graceDays} 天后自动删除） <b className="num text-fg">{stats.spaces.grace}</b></span>
          <span>免费期遗留 <b className="num text-fg">{stats.spaces.legacy}</b></span>
          {stats.spaces.legacy > 0 && (
            <button
              className="text-accent hover:underline"
              onClick={async () => {
                if (!(await confirmDialog({ title: '清理免费期遗留空间？', detail: `删除从未由会员写入、且超过 ${stats.graceDays} 天没有更新的同步空间。用户本机数据不受影响。`, danger: true, okText: '清理' }))) return
                try {
                  const r = await api(key, 'cleanup', {})
                  toast.success(`已清理 ${r.removed} 个`)
                  load()
                } catch (e) {
                  toast.error((e as Error).message)
                }
              }}
            >
              清理
            </button>
          )}
        </div>
      )}

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-12 [&>*]:min-w-0">
        <Card className="p-5 lg:col-span-5">
          <CardTitle>批量生成卡密</CardTitle>
          <div className="grid grid-cols-3 gap-3">
            <Field label="数量">
              <Input inputMode="numeric" value={form.count} onChange={(e) => setForm({ ...form, count: e.target.value })} />
            </Field>
            <Field label="有效期">
              <Select value={form.days} onChange={(v) => setForm({ ...form, days: v })} options={[{ value: '31', label: '31 天' }, { value: '93', label: '93 天' }, { value: '186', label: '186 天' }, { value: '366', label: '366 天' }, { value: '0', label: '永久' }]} />
            </Field>
            <Field label="设备数">
              <Input inputMode="numeric" value={form.maxDevices} onChange={(e) => setForm({ ...form, maxDevices: e.target.value })} />
            </Field>
          </div>
          <Field label="备注" className="mt-3">
            <Input value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder="例如：爱发电自动发货 第 1 批" />
          </Field>
          <p className="mt-2 text-[12px] text-muted">有效期从首次激活开始计算。可把卡密导出后上传到爱发电商品的「自动发货」。</p>
          <Button
            variant="primary"
            className="mt-3 w-full"
            loading={busy === 'create'}
            onClick={async () => {
              setBusy('create')
              try {
                const r = await api(key, 'create', { count: Number(form.count), days: Number(form.days), maxDevices: Number(form.maxDevices), note: form.note })
                setMade(r.codes)
                await load()
              } catch (e) {
                toast.error((e as Error).message)
              } finally {
                setBusy('')
              }
            }}
          >
            生成
          </Button>
          {made.length > 0 && (
            <div className="mt-4">
              <div className="mb-2 flex items-center justify-between text-[13px]">
                <span className="font-medium">本次生成 {made.length} 张（只显示这一次）</span>
                <div className="flex gap-1">
                  <Button size="sm" variant="ghost" onClick={() => navigator.clipboard.writeText(made.map((m) => m.code).join('\n')).then(() => toast.success('已复制'))}>
                    <Copy className="size-4" />
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => download(`penny-codes-${dayjs().format('YYYYMMDD-HHmm')}.csv`, '﻿code,id\n' + made.map((m) => `${m.code},${m.id}`).join('\n'), 'text/csv')}>
                    <Download className="size-4" />
                  </Button>
                </div>
              </div>
              <pre className="max-h-48 overflow-auto rounded-xl bg-surface-2 p-3 font-mono text-[12px] leading-relaxed">{made.map((m) => m.code).join('\n')}</pre>
            </div>
          )}
          <div className="mt-5 border-t border-line pt-4">
            <Field label="按卡密查询">
              <div className="flex gap-2">
                <Input value={lookup} onChange={(e) => setLookup(e.target.value)} placeholder="PNY-…" className="font-mono text-[13px]" />
                <Button
                  onClick={async () => {
                    try {
                      const r = await api(key, 'lookup', { code: lookup })
                      setQ(r.licence.id)
                      setItems([{ id: r.licence.id, exp: r.licence.expiresAt, days: r.licence.days, banned: r.licence.banned, devs: r.licence.devices.length, max: r.licence.maxDevices, note: r.licence.note, at: r.licence.createdAt, act: r.licence.activatedAt, src: r.licence.source }])
                    } catch (e) {
                      toast.error((e as Error).message)
                    }
                  }}
                >
                  查询
                </Button>
              </div>
            </Field>
          </div>
        </Card>

        <div className="lg:col-span-12">
          <AfdianCard adminKey={key} />
        </div>

        <Card className="p-5 lg:col-span-7">
          <CardTitle
            action={
              <form
                className="relative"
                onSubmit={(e) => {
                  e.preventDefault()
                  load()
                }}
              >
                <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted" />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="ID 或备注" className="h-8 w-40 rounded-lg border border-line bg-surface-2 pl-8 pr-2 text-[12.5px] outline-none focus:border-fg" />
              </form>
            }
          >
            卡密列表
          </CardTitle>
          <div className="space-y-1.5">
            {items.map((x) => {
              const st = statusOf(x)
              return (
                <div key={x.id} className="rounded-xl border border-line p-3 text-[12.5px]">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[12px]">{x.id}</span>
                    <Badge tone={STATUS[st][1]}>{STATUS[st][0]}</Badge>
                    <span className="text-muted">{x.exp ? `至 ${dayjs(x.exp).format('YYYY-MM-DD')}` : x.days ? `${x.days} 天（未激活）` : '永久'}</span>
                    <span className="text-muted">设备 {x.devs}/{x.max}</span>
                    {x.src === 'afdian' && <Badge>爱发电</Badge>}
                  </div>
                  {x.note && <div className="mt-1 truncate text-muted">{x.note}</div>}
                  <div className="mt-2 flex flex-wrap gap-1">
                    {x.banned ? (
                      <Button size="sm" variant="ghost" loading={busy === x.id} onClick={() => act(x.id, { unban: true }, '解封')}>
                        解封
                      </Button>
                    ) : (
                      <Button size="sm" variant="ghost" className="text-expense" onClick={() => act(x.id, { ban: true }, '封禁', true)}>
                        封禁
                      </Button>
                    )}
                    <Button size="sm" variant="ghost" onClick={() => act(x.id, { extendDays: 31 }, '延期 31 天')}>
                      +31 天
                    </Button>
                    <Button size="sm" variant={devOpen === x.id ? 'secondary' : 'ghost'} className={clsx(x.devs > x.max && 'text-warn')} onClick={() => setDevOpen(devOpen === x.id ? '' : x.id)} title="设备上限与已绑定设备">
                      设备 {x.devs}/{x.max}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => act(x.id, { lifetime: true }, '改为永久')}>
                      改永久
                    </Button>
                    <Button size="sm" variant="ghost" className={clsx('text-expense')} onClick={() => act(x.id, { delete: true }, '删除', true)}>
                      删除
                    </Button>
                  </div>
                  {devOpen === x.id && <DevicesPanel adminKey={key} id={x.id} onChanged={() => load()} />}
                </div>
              )
            })}
            {!items.length && <div className="py-8 text-center text-[13px] text-muted">还没有卡密</div>}
          </div>
          {cursor && (
            <Button className="mt-3 w-full" onClick={() => load(false)}>
              加载更多
            </Button>
          )}
        </Card>
      </div>
    </Page>
  )
}

interface LicenceDevice {
  id: string
  name: string
  at: number
  seen?: number
}

/** Per-licence device limit + bound devices (unbind one at a time). */
function DevicesPanel({ adminKey, id, onChanged }: { adminKey: string; id: string; onChanged: () => void }) {
  const [lic, setLic] = useState<{ maxDevices: number; devices: LicenceDevice[] } | null>(null)
  const [max, setMax] = useState(3)
  const [busy, setBusy] = useState('')
  const load = () =>
    api(adminKey, 'get', { id })
      .then((r) => {
        setLic(r.licence)
        setMax(r.licence.maxDevices)
      })
      .catch((e) => toast.error((e as Error).message))
  useEffect(() => {
    load()
  }, [id]) // eslint-disable-line react-hooks/exhaustive-deps

  async function update(body: Record<string, unknown>, ok: string) {
    setBusy(JSON.stringify(body))
    try {
      const r = await api(adminKey, 'update', { id, ...body })
      setLic(r.licence)
      setMax(r.licence.maxDevices)
      toast.success(ok)
      onChanged()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy('')
    }
  }

  if (!lic) return <div className="shimmer mt-3 h-20 rounded-xl" />
  const over = lic.devices.length > max
  return (
    <div className="mt-3 space-y-3 rounded-xl bg-surface-2/70 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">设备上限</span>
        <div className="flex items-center rounded-lg border border-line bg-surface">
          <button className="flex size-8 items-center justify-center text-fg-2 disabled:opacity-40" disabled={max <= 1} onClick={() => setMax(max - 1)} aria-label="减少">
            −
          </button>
          <input
            inputMode="numeric"
            value={max}
            onChange={(e) => setMax(Math.max(1, Math.min(20, parseInt(e.target.value.replace(/\D/g, '')) || 1)))}
            className="num h-8 w-10 bg-transparent text-center text-[13px] outline-none"
            aria-label="设备上限"
          />
          <button className="flex size-8 items-center justify-center text-fg-2 disabled:opacity-40" disabled={max >= 20} onClick={() => setMax(max + 1)} aria-label="增加">
            +
          </button>
        </div>
        <span className="text-muted">台（1–20）</span>
        <Button size="sm" variant="primary" disabled={max === lic.maxDevices} loading={busy === JSON.stringify({ maxDevices: max })} onClick={() => update({ maxDevices: max }, `设备上限改为 ${max} 台`)}>
          保存
        </Button>
      </div>
      {over && <p className="text-[12px] text-warn">已绑定 {lic.devices.length} 台，超过新上限：已绑定的设备不会被踢下线，但在解绑到 {max} 台以内之前不能再绑定新设备。</p>}
      <div>
        <div className="mb-1.5 flex items-center justify-between">
          <span className="font-medium">已绑定 {lic.devices.length} 台</span>
          {lic.devices.length > 0 && (
            <button
              className="text-[12px] text-muted hover:text-expense"
              onClick={async () => (await confirmDialog({ title: '解绑全部设备？', detail: '用户需要在每台设备上重新输入卡密。', danger: true, okText: '全部解绑' })) && update({ resetDevices: true }, '已解绑全部设备')}
            >
              全部解绑
            </button>
          )}
        </div>
        {lic.devices.length ? (
          <ul className="space-y-1">
            {lic.devices.map((d) => (
              <li key={d.id} className="flex items-center gap-2 rounded-lg bg-surface px-2.5 py-1.5">
                <span className="min-w-0 flex-1 truncate">{d.name}</span>
                <span className="shrink-0 text-[11.5px] text-muted">
                  绑定 {dayjs(d.at).format('MM-DD')} · 最近 {dayjs(d.seen || d.at).fromNow()}
                </span>
                <Button size="sm" variant="ghost" className="text-expense" loading={busy === JSON.stringify({ removeDevice: d.id })} onClick={() => update({ removeDevice: d.id }, `已解绑 ${d.name}`)}>
                  解绑
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted">还没有设备绑定</p>
        )}
      </div>
    </div>
  )
}

interface AfdianInfo {
  mode: 'delivery' | 'site'
  modeLocked: boolean
  configured: boolean
  itemId: string
  plansConfigured: number
  plansValid: boolean
  plansIgnored?: number
  options: { id: string; name: string; price: string; days: number; url: string }[]
  learned: Record<string, { name: string; price: string; days: number | null }>
  log: { at: number; result: string; hinted?: { out_trade_no: string } | null }[]
  recent: { out_trade_no: string; status: number; total_amount: string; custom_order_id: string; sku_detail: { sku_id: string; name: string; count: number }[]; grants: string | null; create_time: number }[]
  apiError: string
}

function AfdianCard({ adminKey }: { adminKey: string }) {
  const [info, setInfo] = useState<AfdianInfo | null>(null)
  const [err, setErr] = useState('')
  const [no, setNo] = useState('')
  const [busy, setBusy] = useState(false)
  const load = () =>
    api(adminKey, 'afdian')
      .then((r) => {
        setInfo(r)
        setErr('')
      })
      .catch((e) => setErr((e as Error).message))
  useEffect(() => {
    load()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Card className="p-5">
      <CardTitle action={<Button size="sm" variant="ghost" onClick={load}><RefreshCw className="size-4" /></Button>}>爱发电</CardTitle>
      {err && <div className="rounded-xl bg-expense-soft px-3.5 py-2.5 text-[12.5px] text-expense">{err}</div>}
      {info && (
        <div className="space-y-4 text-[12.5px]">
          <div className="flex flex-wrap gap-2">
            <Badge tone={info.configured ? 'income' : 'warn'}>{info.configured ? '凭证已配置' : '未配置 AFDIAN_USER_ID / AFDIAN_TOKEN'}</Badge>
            {info.configured && <Badge tone={info.apiError ? 'expense' : 'income'}>{info.apiError ? '接口连接失败' : '接口连接正常'}</Badge>}
            {!info.plansValid && <Badge tone="warn">AFDIAN_PLANS 不是合法 JSON（已忽略，按商品名识别）</Badge>}
            {info.plansValid && !!info.plansIgnored && <Badge tone="warn">AFDIAN_PLANS 有 {info.plansIgnored} 项没有真实 ID（已忽略，按规格名识别）</Badge>}
            <span className="text-muted">商品 ID：<span className="font-mono">{info.itemId}</span></span>
          </div>
          {info.apiError && <div className="rounded-xl bg-expense-soft px-3.5 py-2.5 text-expense">{info.apiError}（请检查 AFDIAN_USER_ID 与 AFDIAN_TOKEN 是否填反或有多余空格）</div>}

          <div>
            <div className="mb-1.5 font-medium">发卡方式（只能选一种，否则一笔订单会得到两张卡密）</div>
            <div className="grid gap-2 sm:grid-cols-2">
              {([
                ['delivery', '爱发电自动发货', '在爱发电商品里上传本后台生成的卡密，买家付款后在爱发电直接看到卡密。本站不按订单另发。'],
                ['site', '本站按订单发卡', '爱发电不放卡密。本站收到付款通知后生成卡密：App 内购买自动激活，或用订单号兑换。'],
              ] as const).map(([m, title, desc]) => (
                <button
                  key={m}
                  disabled={info.modeLocked || busy}
                  onClick={async () => {
                    if (m === info.mode) return
                    if (!(await confirmDialog({ title: `改为「${title}」？`, detail: m === 'site' ? '请先在爱发电商品里关闭自动发货、清空卡密库存，否则买家会同时拿到两张卡密。' : '请确认爱发电商品已开启自动发货并上传了足够的卡密。之后订单号兑换会提示买家去爱发电查看卡密。', okText: '切换' }))) return
                    setBusy(true)
                    try {
                      await api(adminKey, 'afdian-mode', { mode: m })
                      await load()
                    } catch (e) {
                      toast.error((e as Error).message)
                    } finally {
                      setBusy(false)
                    }
                  }}
                  className={clsx('rounded-xl border p-3 text-left transition disabled:cursor-not-allowed', info.mode === m ? 'border-fg ring-1 ring-fg' : 'border-line hover:border-line-strong')}
                >
                  <div className="font-medium">
                    {title}
                    {info.mode === m && <span className="ml-1.5 text-muted">· 当前</span>}
                  </div>
                  <div className="mt-0.5 leading-snug text-muted">{desc}</div>
                </button>
              ))}
            </div>
            {info.modeLocked && <p className="mt-1.5 text-muted">已由环境变量 AFDIAN_MODE 固定。</p>}
          </div>

          <div>
            <div className="mb-1.5 font-medium">App 里显示的购买选项</div>
            <div className="flex flex-wrap gap-2">
              {info.options.map((o) => (
                <span key={o.id} className="rounded-lg bg-surface-2 px-2.5 py-1.5">
                  {o.name} {o.price} · {o.days ? `${o.days} 天` : '永久/待识别'} · {info.mode === 'delivery' ? '卡密由爱发电发货' : o.url.includes('{cid}') ? '付款后自动激活' : '付款后用订单号兑换'}
                </span>
              ))}
            </div>
            {!Object.keys(info.learned).length && <p className="mt-1.5 text-muted">还没有识别到具体规格。每个规格成交一次后会自动记录，之后 App 里会出现直达该规格、付款后自动激活的按钮。</p>}
          </div>

          <div>
            <div className="mb-1.5 font-medium">最近订单（来自爱发电接口）</div>
            {info.recent.length ? (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[560px] text-left">
                  <thead className="text-muted">
                    <tr>
                      <th className="py-1 pr-3 font-normal">订单号</th>
                      <th className="py-1 pr-3 font-normal">规格</th>
                      <th className="py-1 pr-3 font-normal">金额</th>
                      <th className="py-1 pr-3 font-normal">状态</th>
                      <th className="py-1 font-normal">{info.mode === 'delivery' ? '对应会员' : '发放'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {info.recent.map((o) => (
                      <tr key={o.out_trade_no} className="border-t border-line">
                        <td className="py-1.5 pr-3 font-mono text-[11.5px]">{o.out_trade_no}</td>
                        <td className="py-1.5 pr-3">{o.sku_detail.map((s) => `${s.name}×${s.count}`).join('、') || '—'}</td>
                        <td className="py-1.5 pr-3">¥{o.total_amount}</td>
                        <td className="py-1.5 pr-3">{Number(o.status) === 2 ? '已付款' : o.status}</td>
                        <td className="py-1.5">{o.grants ?? <span className="text-muted">不是会员商品</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-muted">{info.configured ? '暂无订单' : '配置凭证后显示'}</p>
            )}
          </div>

          <div>
            <div className="mb-1.5 font-medium">Webhook 记录</div>
            {info.log.length ? (
              <ul className="space-y-1">
                {info.log.map((l, i) => (
                  <li key={i} className="flex gap-3">
                    <span className="shrink-0 text-muted">{dayjs(l.at).format('MM-DD HH:mm:ss')}</span>
                    <span className="font-mono text-[11.5px] text-muted">{l.hinted?.out_trade_no || '—'}</span>
                    <span>{l.result}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted">还没有收到推送。在爱发电开发者页面把 Webhook 设为 https://penny.astrumstudio.top/api/afdian/webhook 后可以点「发送测试」。</p>
            )}
          </div>

          <div className="flex gap-2">
            <Input value={no} onChange={(e) => setNo(e.target.value.trim())} placeholder={info.mode === 'delivery' ? '自动发货出问题时：按订单号手动补发' : '按订单号补发卡密'} className="font-mono text-[13px]" />
            <Button
              loading={busy}
              disabled={!no}
              onClick={async () => {
                setBusy(true)
                try {
                  const r = await api(adminKey, 'fulfill', { orderNo: no })
                  await navigator.clipboard.writeText(r.code).catch(() => {})
                  toast.success(`卡密 ${r.code}（已复制）`)
                  load()
                } catch (e) {
                  toast.error((e as Error).message)
                } finally {
                  setBusy(false)
                }
              }}
            >
              补发
            </Button>
          </div>
        </div>
      )}
    </Card>
  )
}
