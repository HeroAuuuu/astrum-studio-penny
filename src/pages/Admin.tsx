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

const statusOf = (x: Item) => (x.banned ? 'banned' : x.exp && x.exp < Date.now() ? 'expired' : x.act ? 'active' : 'unused')
const STATUS = { banned: ['已封禁', 'expense'], expired: ['已过期', 'warn'], active: ['使用中', 'income'], unused: ['未激活', 'neutral'] } as const

export default function Admin() {
  const [key, setKey] = useAdminKey()
  const [input, setInput] = useState('')
  const [stats, setStats] = useState<{ licences: number; activeLicences: number; syncSpaces: number } | null>(null)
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
                    <Button size="sm" variant="ghost" onClick={() => act(x.id, { resetDevices: true }, '重置设备')}>
                      重置设备
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => act(x.id, { lifetime: true }, '改为永久')}>
                      改永久
                    </Button>
                    <Button size="sm" variant="ghost" className={clsx('text-expense')} onClick={() => act(x.id, { delete: true }, '删除', true)}>
                      删除
                    </Button>
                  </div>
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
