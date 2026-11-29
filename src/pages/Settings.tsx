import clsx from 'clsx'
import { useEffect, useRef, useState } from 'react'
import { Check, ChevronRight, Database, Download, Eye, EyeOff, ExternalLink, FileSpreadsheet, KeyRound, Monitor, Moon, Palette, RefreshCw, Shield, Cpu, Sun, Tags, Trash2, Upload, User, Wallet, Zap, Plus, Archive, Code2, BellRing, CalendarPlus, Copy, Brain, X } from 'lucide-react'
import { Page, PageHeader } from '../components/Layout'
import { Badge, Button, Card, CategoryIcon, Field, Input, Segmented, Select, Switch } from '../components/ui'
import { Sheet, toast, confirmDialog } from '../components/ui/overlay'
import { useSettings, type Accent } from '../store/settings'
import { PROVIDERS, getPreset } from '../lib/ai/providers'
import { listModels, resolveConfig } from '../lib/ai/client'
import { contextWindow, forget, getMemory, remember, setMemory } from '../lib/ai/memory'
import { useLiveQuery } from 'dexie-react-hooks'
import { aiTest } from '../lib/ai/features'
import { useAccounts, useCategories } from '../lib/hooks'
import { db, uid, type Category } from '../lib/db'
import { ICON_NAMES, PALETTE } from '../lib/icons'
import { exportBackup, exportCSV, importBackup, parseBillFile, dedupe } from '../lib/io'
import { addTxs, buildHistory, type TxDraft } from '../lib/tx'
import { clearAll, loadDemo } from '../lib/demo'
import { dayjs, fmt } from '../lib/format'
import { deleteCloudCopy, disableSync, generateSyncKey, normalizeSyncKey, onSyncState, syncNow } from '../lib/sync'
import { exportReminderICS, enableNotifications } from '../lib/reminder'
import { isIOS, isStandalone } from '../lib/install'
import { InstallGuide } from '../components/InstallGuide'

const ACCENTS: { id: Accent; color: string; name: string }[] = [
  { id: 'ink', color: 'oklch(0.235 0.006 60)', name: '墨' },
  { id: 'forest', color: 'oklch(0.46 0.075 158)', name: '松' },
  { id: 'navy', color: 'oklch(0.42 0.085 258)', name: '靛' },
  { id: 'brick', color: 'oklch(0.5 0.12 35)', name: '砖' },
  { id: 'ochre', color: 'oklch(0.58 0.11 72)', name: '赭' },
  { id: 'plum', color: 'oklch(0.45 0.08 340)', name: '梅' },
]

export default function Settings() {
  useEffect(() => {
    const id = location.hash.slice(1)
    if (id) setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80)
  }, [])
  return (
    <Page>
      <PageHeader title="设置" sub="账本保存在本机；开启同步后会加密备份到云端" />
      <div className="mb-4 md:hidden">
        <InstallGuide />
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 [&>*]:min-w-0">
        <div className="space-y-4">
          <AISection />
          <MemorySection />
        </div>
        <div className="space-y-4">
          <AppearanceSection />
          <GeneralSection />
          <ReminderSection />
          <ManageSection />
          <SyncSection />
          <DataSection />
          <About />
        </div>
      </div>
    </Page>
  )
}

function Section({ id, icon: Icon, title, children, desc }: { id?: string; icon: typeof User; title: string; desc?: string; children: React.ReactNode }) {
  return (
    <Card id={id} className="scroll-mt-24 p-5">
      <div className="mb-4 flex items-start gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-surface-2 text-fg-2">
          <Icon className="size-[18px]" />
        </span>
        <div>
          <h2 className="text-[16px] font-semibold tracking-tight">{title}</h2>
          {desc && <p className="mt-0.5 text-[12.5px] leading-relaxed text-muted">{desc}</p>}
        </div>
      </div>
      {children}
    </Card>
  )
}

function Row({ label, desc, children }: { label: string; desc?: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 py-2.5">
      <div className="min-w-0 flex-1">
        <div className="text-[14px] font-medium">{label}</div>
        {desc && <div className="text-[12px] text-muted">{desc}</div>}
      </div>
      <div className="flex min-w-0 max-w-[55%] shrink-0 justify-end">{children}</div>
    </div>
  )
}

/* ---------------- AI ---------------- */

function AISection() {
  const s = useSettings()
  const p = getPreset(s.aiProvider)
  const c = s.providers[p.id] ?? { apiKey: '', baseURL: '', model: '' }
  const [show, setShow] = useState(false)
  const [testing, setTesting] = useState(false)
  const [models, setModels] = useState<string[]>([])
  const [loadingModels, setLoadingModels] = useState(false)
  const [result, setResult] = useState<{ ok: boolean; msg: string } | null>(null)
  useEffect(() => {
    setModels([])
    setResult(null)
  }, [p.id])

  const model = c.model || p.model
  const allModels = [...new Set([...p.models, ...models])]

  async function test() {
    setTesting(true)
    setResult(null)
    const t0 = performance.now()
    try {
      const r = await aiTest()
      setResult({ ok: true, msg: `连接成功 · ${Math.round(performance.now() - t0)}ms · “${r.trim().slice(0, 20)}”` })
    } catch (e) {
      setResult({ ok: false, msg: (e as Error).message })
      // a wrong/retired model name is the most common cause: show what the provider actually offers
      listModels(resolveConfig())
        .then((list) => {
          if (list.length && !list.includes(model)) {
            setModels(list)
            setResult({ ok: false, msg: `${(e as Error).message}（服务商的模型列表里没有「${model}」，请从下方选择一个）` })
          }
        })
        .catch(() => {})
    } finally {
      setTesting(false)
    }
  }

  async function fetchModels() {
    setLoadingModels(true)
    try {
      const list = await listModels(resolveConfig())
      setModels(list)
      toast.success(`获取到 ${list.length} 个模型`)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setLoadingModels(false)
    }
  }

  return (
    <Section id="ai" icon={Cpu} title="AI 模型" desc="自带 Key（BYOK）。Key 只存在本机浏览器，请求从你的浏览器直接发往模型服务商，不经过任何中转服务器。">
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
        {PROVIDERS.map((x) => {
          const configured = !!s.providers[x.id]?.apiKey || (!x.needsKey && !!s.providers[x.id])
          return (
            <button
              key={x.id}
              onClick={() => s.set({ aiProvider: x.id })}
              className={clsx(
                'relative flex h-[58px] flex-col items-center justify-center rounded-xl border px-1 text-center text-[13px] font-medium transition',
                s.aiProvider === x.id ? 'border-fg bg-surface text-fg ring-1 ring-fg' : 'border-line bg-surface-2/50 text-fg-2 hover:border-line-strong',
              )}
            >
              {x.name}
              <span className="text-[10.5px] font-normal text-muted">{x.protocol === 'anthropic' ? 'Anthropic' : x.vision ? '支持识图' : '文本'}</span>
              {configured && <span className="absolute right-1.5 top-1.5 size-1.5 rounded-full bg-income" />}
            </button>
          )
        })}
      </div>

      {p.note && <div className="mt-3 rounded-xl bg-surface-2 px-3.5 py-2.5 text-[12.5px] leading-relaxed text-fg-2">{p.note}</div>}

      <div className="mt-4 space-y-3.5">
        {(p.needsKey || p.id === 'custom') && (
          <Field
            label={
              <span className="flex items-center gap-1.5">
                <KeyRound className="size-3.5" /> API Key
              </span>
            }
            hint={
              p.keyUrl && (
                <a href={p.keyUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-accent">
                  获取 Key <ExternalLink className="size-3" />
                </a>
              )
            }
          >
            <div className="relative">
              <Input
                type={show ? 'text' : 'password'}
                value={c.apiKey}
                onChange={(e) => s.setProvider(p.id, { apiKey: e.target.value })}
                placeholder={p.protocol === 'anthropic' ? 'sk-ant-…' : 'sk-…'}
                autoComplete="off"
                spellCheck={false}
                className="pr-11 font-mono text-[13px]"
              />
              <button onClick={() => setShow((v) => !v)} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted" aria-label="显示 Key">
                {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </button>
            </div>
          </Field>
        )}
        {!p.official && (
          <Field label="接口地址" hint={p.id === 'ollama' ? '默认本机 11434 端口' : 'OpenAI 兼容，通常以 /v1 结尾'}>
            <Input value={c.baseURL} onChange={(e) => s.setProvider(p.id, { baseURL: e.target.value })} placeholder={p.baseURL || 'https://your-endpoint/v1'} spellCheck={false} className="font-mono text-[13px]" />
          </Field>
        )}
        <Field
          label="模型"
          hint={
            <button onClick={fetchModels} disabled={loadingModels} className="inline-flex items-center gap-1 text-accent disabled:opacity-50">
              <RefreshCw className={clsx('size-3', loadingModels && 'animate-spin')} /> 获取模型列表
            </button>
          }
        >
          {p.models.length > 0 && (
            <div className="mb-2 flex flex-wrap gap-1.5">
              {p.models.map((m) => (
                <button key={m} onClick={() => s.setProvider(p.id, { model: m === p.model ? '' : m })} className={clsx('rounded-full px-2.5 py-1 font-mono text-[11.5px] transition', model === m ? 'bg-fg text-bg' : 'bg-surface-2 text-fg-2 hover:bg-surface-3')}>
                  {m}
                  {m === p.model && <span className="ml-1 font-sans opacity-60">推荐</span>}
                </button>
              ))}
            </div>
          )}
          <Input list={`models-${p.id}`} value={c.model} onChange={(e) => s.setProvider(p.id, { model: e.target.value })} placeholder={p.model ? `${p.model}（默认）` : '模型名称'} spellCheck={false} className="font-mono text-[13px]" />
          <datalist id={`models-${p.id}`}>
            {allModels.map((m) => (
              <option key={m} value={m} />
            ))}
          </datalist>
          {models.length > 0 && (
            <div className="mt-2 max-h-28 overflow-y-auto rounded-xl bg-surface-2 p-2">
              <div className="mb-1 text-[11.5px] text-muted">服务商当前可用的模型（点选）</div>
              <div className="flex flex-wrap gap-1">
                {models.slice(0, 80).map((m) => (
                  <button key={m} onClick={() => s.setProvider(p.id, { model: m })} className={clsx('rounded-md px-1.5 py-0.5 font-mono text-[11px]', model === m ? 'bg-fg text-bg' : 'text-fg-2 hover:bg-surface')}>
                    {m}
                  </button>
                ))}
              </div>
            </div>
          )}
        </Field>

        <details className="group rounded-xl border border-line px-3.5 py-2.5">
          <summary className="flex cursor-pointer list-none items-center justify-between text-[13.5px] font-medium text-fg-2">
            高级设置
            <ChevronRight className="size-4 text-muted transition group-open:rotate-90" />
          </summary>
          <div className="mt-3 space-y-3.5 pb-1">
            {p.official && (
              <Field label="接口地址" hint={c.baseURL ? <button className="text-accent" onClick={() => s.setProvider(p.id, { baseURL: '' })}>恢复官方地址</button> : '已预设官方地址，用中转时再改'}>
                <Input value={c.baseURL} onChange={(e) => s.setProvider(p.id, { baseURL: e.target.value })} placeholder={p.baseURL} spellCheck={false} className="font-mono text-[13px]" />
              </Field>
            )}
            {p.protocol === 'openai' && (
              <Field label="识图模型" hint="识别截图时使用，留空用预设">
                <Input list={`models-${p.id}`} value={c.visionModel ?? ''} onChange={(e) => s.setProvider(p.id, { visionModel: e.target.value || undefined })} placeholder={p.visionModel ?? '留空则使用上面的模型'} spellCheck={false} className="font-mono text-[13px]" />
              </Field>
            )}
            <Field label="上下文长度（tokens）" hint={`留空自动：约 ${Math.round(contextWindow({ providerId: p.id, model }) / 1000)}k`}>
              <Input
                inputMode="numeric"
                value={c.contextWindow ? String(c.contextWindow) : ''}
                onChange={(e) => s.setProvider(p.id, { contextWindow: parseInt(e.target.value.replace(/\D/g, ''), 10) || undefined })}
                placeholder="例如 64000"
                className="font-mono text-[13px]"
              />
            </Field>
            <p className="text-[11.5px] leading-relaxed text-muted">对话会携带历史记录，上下文越长越贵。默认按 128k 以内组织历史，较早的内容会自动整理成摘要。</p>
          </div>
        </details>

        <div className="flex items-center gap-2 pt-1">
          <Button variant="primary" onClick={test} loading={testing}>
            {!testing && <Zap className="size-4" />} 测试连接
          </Button>
          {result && <span className={clsx('min-w-0 flex-1 text-[12.5px] leading-snug', result.ok ? 'text-income' : 'text-expense')}>{result.msg}</span>}
        </div>
      </div>

      <div className="mt-5 border-t border-line pt-3">
        <Row label="AI 性格" desc="影响分析和建议的语气">
          <Select
            value={s.aiPersona}
            onChange={(v) => s.set({ aiPersona: v as typeof s.aiPersona })}
            options={[
              { value: 'buddy', label: '温和' },
              { value: 'pro', label: '专业' },
              { value: 'strict', label: '严格' },
            ]}
            className="w-36"
          />
        </Row>
        {p.protocol === 'openai' && (
          <Row label="创造性" desc={`temperature ${s.temperature}`}>
            <input type="range" min={0} max={1} step={0.1} value={s.temperature} onChange={(e) => s.set({ temperature: parseFloat(e.target.value) })} className="w-32 accent-[var(--accent)]" />
          </Row>
        )}
        <Row label="智能分类" desc="根据备注和历史自动匹配分类（本地，不耗 Token）">
          <Switch checked={s.aiAutoCategory} onChange={(v) => s.set({ aiAutoCategory: v })} />
        </Row>
      </div>

      <div className="mt-3 flex gap-2.5 rounded-xl bg-surface-2 p-3.5 text-[12px] leading-relaxed text-fg-2">
        <Shield className="mt-0.5 size-4 shrink-0 text-income" />
        <div>
          隐私：只有当你使用 AI 功能时，相关的账目摘要才会发送给你选择的模型服务商。若遇到「网络请求失败」，通常是该服务商不允许浏览器直连（CORS），可换服务商或使用支持 CORS 的中转 Base URL。
        </div>
      </div>
    </Section>
  )
}

/* ---------------- Long-term memory ---------------- */

function MemorySection() {
  const list = useLiveQuery(() => getMemory(), [], [] as string[])
  const [draft, setDraft] = useState('')
  return (
    <Section icon={Brain} title="长期记忆" desc="AI 在对话中记下的关于你的信息（如生活费、预算偏好、目标），所有对话共享。也可以手动添加或删除。">
      {list.length ? (
        <ul className="space-y-1.5">
          {list.map((m, i) => (
            <li key={i} className="group flex items-start gap-2 rounded-xl bg-surface-2 px-3 py-2 text-[13px] leading-relaxed">
              <span className="min-w-0 flex-1 text-fg-2">{m}</span>
              <button onClick={() => forget(i)} className="shrink-0 rounded-md p-1 text-muted opacity-60 hover:text-expense group-hover:opacity-100" aria-label="删除这条记忆">
                <X className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <div className="rounded-xl bg-surface-2 px-4 py-4 text-center text-[12.5px] text-muted">还没有记忆。和 AI 聊到你的生活费、预算或目标时，它会自动记下。</div>
      )}
      <form
        className="mt-3 flex gap-2"
        onSubmit={async (e) => {
          e.preventDefault()
          if (!draft.trim()) return
          await remember(draft)
          setDraft('')
        }}
      >
        <Input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="例如：每月 5 号收到生活费 2000" />
        <Button type="submit" variant="secondary">
          添加
        </Button>
      </form>
      {list.length > 0 && (
        <button
          onClick={async () => (await confirmDialog({ title: '清空长期记忆？', danger: true, okText: '清空' })) && setMemory([])}
          className="mt-2 text-[12px] text-muted hover:text-expense"
        >
          清空全部
        </button>
      )}
    </Section>
  )
}

/* ---------------- Appearance ---------------- */

function AppearanceSection() {
  const s = useSettings()
  return (
    <Section icon={Palette} title="外观">
      <Segmented
        layoutId="theme"
        value={s.theme}
        onChange={(v) => s.set({ theme: v })}
        className="w-full"
        options={[
          { value: 'light', label: <><Sun className="size-4" />浅色</> },
          { value: 'dark', label: <><Moon className="size-4" />深色</> },
          { value: 'system', label: <><Monitor className="size-4" />跟随</> },
        ]}
      />
      <div className="mt-4 grid grid-cols-6 gap-2">
        {ACCENTS.map((a) => (
          <button key={a.id} onClick={() => s.set({ accent: a.id })} className="flex flex-col items-center gap-1.5">
            <span className={clsx('flex size-9 items-center justify-center rounded-full text-white transition', s.accent === a.id && 'ring-2 ring-offset-2 ring-offset-surface')} style={{ background: a.color, ['--tw-ring-color' as string]: 'var(--border-strong)' }}>
              {s.accent === a.id && <Check className="size-4" strokeWidth={3} />}
            </span>
            <span className="text-[11.5px] text-muted">{a.name}</span>
          </button>
        ))}
      </div>
      <div className="mt-2 border-t border-line pt-1">
        <Row label="隐藏金额" desc="在公共场合保护隐私">
          <Switch checked={s.hideAmounts} onChange={(v) => s.set({ hideAmounts: v })} />
        </Row>
      </div>
    </Section>
  )
}

/* ---------------- General ---------------- */

function GeneralSection() {
  const s = useSettings()
  const accs = useAccounts()
  return (
    <Section icon={User} title="通用">
      <Row label="昵称" desc="Penny 会这样称呼你">
        <Input value={s.nickname} onChange={(e) => s.set({ nickname: e.target.value })} placeholder="同学" className="h-9 w-32 text-[14px]" />
      </Row>
      <Row label="账期起始日" desc="生活费几号到账？按这天切分月份">
        <Select value={String(s.monthStartDay)} onChange={(v) => s.set({ monthStartDay: parseInt(v) })} options={Array.from({ length: 28 }, (_, i) => ({ value: String(i + 1), label: `每月 ${i + 1} 号` }))} className="w-32" />
      </Row>
      <Row label="默认账户">
        <Select value={s.defaultAccountId} onChange={(v) => s.set({ defaultAccountId: v })} options={accs.map((a) => ({ value: a.id, label: a.name }))} className="w-32" />
      </Row>
      <Row label="货币符号">
        <Select value={s.currency} onChange={(v) => s.set({ currency: v })} options={['¥', '$', '€', '£', 'HK$', 'NT$', '₩', 'JP¥'].map((x) => ({ value: x, label: x }))} className="w-32" />
      </Row>
    </Section>
  )
}

/* ---------------- Reminder ---------------- */

function ReminderSection() {
  const s = useSettings()
  const [perm, setPerm] = useState(() => ('Notification' in window ? Notification.permission : 'unsupported'))
  return (
    <Section id="reminder" icon={BellRing} title="记账提醒" desc="养成每天记一笔的习惯。">
      <Row label="提醒时间" desc="每天这个时间提醒你">
        <Input type="time" value={s.reminderTime} onChange={(e) => e.target.value && s.set({ reminderTime: e.target.value })} className="h-9 w-[96px] px-3 text-center text-[14px]" />
      </Row>
      <div className="mt-2 space-y-2">
        <div className="rounded-xl border border-line p-3.5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-[14px] font-medium">添加到手机日历</div>
              <div className="mt-0.5 text-[12px] leading-relaxed text-muted">最可靠：由系统日历按时提醒，不需要打开网页。下载后用手机打开文件，添加到日历即可。修改时间后需重新添加。</div>
            </div>
            <Button size="sm" variant="secondary" className="shrink-0" onClick={() => exportReminderICS(s.reminderTime)}>
              <CalendarPlus className="size-4" /> 添加
            </Button>
          </div>
        </div>
        <div className="rounded-xl border border-line p-3.5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-[14px] font-medium">网页通知</div>
              <div className="mt-0.5 text-[12px] leading-relaxed text-muted">网页或已安装的 App 在后台运行时，到点且今天还没记账就发通知。浏览器完全关闭后不会提醒。</div>
            </div>
            {perm === 'granted' ? (
              <Switch checked={s.reminderOn} onChange={(v) => s.set({ reminderOn: v })} label="网页通知" />
            ) : perm === 'unsupported' ? (
              <span className="max-w-[9rem] shrink-0 text-right text-[12px] leading-snug text-muted">{isIOS() && !isStandalone() ? 'iPhone 需先添加到主屏幕，从主屏幕打开后可开启' : '当前浏览器不支持'}</span>
            ) : (
              <Button
                size="sm"
                variant="secondary"
                className="shrink-0"
                onClick={async () => {
                  try {
                    await enableNotifications()
                    setPerm('granted')
                    s.set({ reminderOn: true })
                    toast.success('已开启网页通知')
                  } catch (e) {
                    setPerm('Notification' in window ? Notification.permission : 'unsupported')
                    toast.error((e as Error).message)
                  }
                }}
              >
                开启
              </Button>
            )}
          </div>
        </div>
      </div>
    </Section>
  )
}

/* ---------------- Categories & accounts ---------------- */

function ManageSection() {
  const [open, setOpen] = useState<'cat' | 'acc' | null>(null)
  return (
    <Section icon={Tags} title="分类与账户">
      <button onClick={() => setOpen('cat')} className="flex w-full items-center gap-3 rounded-xl p-2 text-left transition hover:bg-surface-2">
        <Tags className="size-5 text-muted" />
        <span className="flex-1 text-[14px] font-medium">管理分类</span>
        <ChevronRight className="size-4 text-muted" />
      </button>
      <button onClick={() => setOpen('acc')} className="flex w-full items-center gap-3 rounded-xl p-2 text-left transition hover:bg-surface-2">
        <Wallet className="size-5 text-muted" />
        <span className="flex-1 text-[14px] font-medium">管理账户</span>
        <ChevronRight className="size-4 text-muted" />
      </button>
      <CategoryManager open={open === 'cat'} onClose={() => setOpen(null)} />
      <AccountManager open={open === 'acc'} onClose={() => setOpen(null)} />
    </Section>
  )
}

function CategoryManager({ open, onClose }: { open: boolean; onClose: () => void }) {
  const cats = useCategories()
  const [type, setType] = useState<'expense' | 'income'>('expense')
  const [edit, setEdit] = useState<Partial<Category> | null>(null)
  const list = cats.filter((c) => c.type === type)
  return (
    <>
      <Sheet open={open && !edit} onClose={onClose} title="管理分类" wide>
        <div className="mb-3 flex items-center justify-between">
          <Segmented layoutId="cm-type" value={type} onChange={setType} options={[{ value: 'expense', label: '支出' }, { value: 'income', label: '收入' }]} />
          <Button size="sm" variant="soft" onClick={() => setEdit({ type, icon: 'Tag', color: PALETTE[Math.floor(Math.random() * 12)], keywords: [] })}>
            <Plus className="size-4" /> 新分类
          </Button>
        </div>
        <div className="space-y-1.5">
          {list
            .filter((c) => !c.parentId)
            .map((c) => {
              const kids = list.filter((k) => k.parentId === c.id)
              return (
                <div key={c.id} className="rounded-xl border border-line p-1.5">
                  <div className="flex items-center gap-1">
                    <button onClick={() => setEdit(c)} className={clsx('flex min-w-0 flex-1 items-center gap-2.5 rounded-lg p-1 text-left transition hover:bg-surface-2', c.hidden && 'opacity-45')}>
                      <CategoryIcon icon={c.icon} color={c.color} size="sm" />
                      <span className="min-w-0 flex-1 truncate text-[13.5px] font-medium">{c.name}</span>
                      {c.hidden && <Badge>隐藏</Badge>}
                    </button>
                    <button
                      onClick={() => setEdit({ type, icon: c.icon, color: c.color, keywords: [], parentId: c.id })}
                      className="flex h-8 shrink-0 items-center gap-1 rounded-lg px-2 text-[12px] text-muted hover:bg-surface-2 hover:text-fg"
                    >
                      <Plus className="size-3.5" /> 子分类
                    </button>
                  </div>
                  {kids.length > 0 && (
                    <div className="mt-1 flex flex-wrap gap-1.5 pl-11">
                      {kids.map((k) => (
                        <button key={k.id} onClick={() => setEdit(k)} className={clsx('rounded-full border border-line px-2.5 py-1 text-[12.5px] text-fg-2 hover:border-line-strong', k.hidden && 'opacity-45')}>
                          {k.name}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )
            })}
        </div>
        <p className="mt-3 text-[12px] text-muted">关键词用于智能分类：备注里出现关键词时自动选中该分类（子分类优先）。子分类的统计和预算会汇总到一级分类。</p>
      </Sheet>
      <Sheet open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? '编辑分类' : '新分类'} wide>
        {edit && (
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <CategoryIcon icon={edit.icon} color={edit.color} size="lg" />
              <Input value={edit.name ?? ''} onChange={(e) => setEdit({ ...edit, name: e.target.value })} placeholder="分类名称" />
            </div>
            <div className="flex flex-wrap gap-2">
              {PALETTE.map((c) => (
                <button key={c} onClick={() => setEdit({ ...edit, color: c })} className={clsx('size-7 rounded-full', edit.color === c && 'ring-2 ring-offset-2 ring-offset-surface')} style={{ background: c, ['--tw-ring-color' as string]: c }} aria-label={c} />
              ))}
            </div>
            <div className="grid max-h-48 grid-cols-8 gap-1.5 overflow-y-auto rounded-xl bg-surface-2 p-2 sm:grid-cols-10">
              {ICON_NAMES.map((n) => (
                <button key={n} onClick={() => setEdit({ ...edit, icon: n })} className={clsx('rounded-xl p-0.5 transition', edit.icon === n ? 'bg-surface ring-2 ring-accent' : 'hover:bg-surface')}>
                  <CategoryIcon icon={n} color={edit.icon === n ? edit.color : 'var(--muted)'} size="sm" className="!bg-transparent" />
                </button>
              ))}
            </div>
            <Field label="上级分类" hint="设为子分类后，统计和预算会汇总到上级">
              <Select
                value={edit.parentId ?? ''}
                onChange={(v) => setEdit({ ...edit, parentId: v || undefined })}
                options={[
                  { value: '', label: '无（作为一级分类）' },
                  ...cats
                    .filter((c) => c.type === (edit.type ?? type) && !c.parentId && c.id !== edit.id && !(edit.id && cats.some((k) => k.parentId === edit.id)))
                    .map((c) => ({ value: c.id, label: c.name })),
                ]}
              />
            </Field>
            <Field label="关键词" hint="用空格分隔">
              <Input value={(edit.keywords ?? []).join(' ')} onChange={(e) => setEdit({ ...edit, keywords: e.target.value.split(/\s+/).filter(Boolean) })} placeholder="例如：瑞幸 星巴克 咖啡" />
            </Field>
            {edit.id && (
              <Row label="在记账面板中隐藏">
                <Switch checked={!!edit.hidden} onChange={(v) => setEdit({ ...edit, hidden: v })} />
              </Row>
            )}
            <div className="flex gap-2">
              {edit.id && (
                <Button
                  variant="ghost"
                  className="text-expense"
                  onClick={async () => {
                    const n = await db.transactions.where('categoryId').equals(edit.id!).count()
                    if (n) return toast.error(`该分类下有 ${n} 笔账目，可以选择隐藏`)
                    if (cats.some((k) => k.parentId === edit.id)) return toast.error('请先删除或移出它的子分类')
                    if (await confirmDialog({ title: `删除分类「${edit.name}」？`, danger: true, okText: '删除' })) {
                      await db.categories.delete(edit.id!)
                      setEdit(null)
                    }
                  }}
                >
                  <Trash2 className="size-4" />
                </Button>
              )}
              <Button
                variant="primary"
                className="flex-1"
                onClick={async () => {
                  if (!edit.name?.trim()) return toast.error('请输入名称')
                  const order = edit.order ?? cats.filter((c) => c.type === edit.type).length
                  await db.categories.put({ id: edit.id ?? uid(), name: edit.name.trim(), icon: edit.icon ?? 'Tag', color: edit.color ?? PALETTE[0], type: edit.type ?? type, order, budget: edit.parentId ? undefined : edit.budget, hidden: edit.hidden, keywords: edit.keywords, parentId: edit.parentId })
                  setEdit(null)
                }}
              >
                保存
              </Button>
            </div>
          </div>
        )}
      </Sheet>
    </>
  )
}

function AccountManager({ open, onClose }: { open: boolean; onClose: () => void }) {
  const accs = useAccounts()
  const [name, setName] = useState('')
  return (
    <Sheet open={open} onClose={onClose} title="管理账户">
      <div className="space-y-1.5">
        {accs.map((a) => (
          <div key={a.id} className={clsx('flex items-center gap-3 rounded-xl border border-line p-2', a.archived && 'opacity-50')}>
            <CategoryIcon icon={a.icon} color={a.color} size="sm" />
            <input defaultValue={a.name} onBlur={(e) => e.target.value.trim() && db.accounts.update(a.id, { name: e.target.value.trim() })} className="min-w-0 flex-1 bg-transparent text-[14px] font-medium outline-none" />
            <button onClick={() => db.accounts.update(a.id, { archived: !a.archived })} className="flex h-8 items-center gap-1 rounded-xl px-2 text-[12px] text-muted hover:bg-surface-2" title={a.archived ? '恢复' : '归档'}>
              <Archive className="size-3.5" /> {a.archived ? '恢复' : '归档'}
            </button>
          </div>
        ))}
      </div>
      <div className="mt-3 flex gap-2">
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="新账户名称，如 招商银行" />
        <Button
          variant="primary"
          onClick={async () => {
            if (!name.trim()) return
            await db.accounts.add({ id: uid(), name: name.trim(), kind: 'other', icon: 'Wallet', color: PALETTE[accs.length % PALETTE.length], initial: 0, order: accs.length })
            setName('')
          }}
        >
          添加
        </Button>
      </div>
    </Sheet>
  )
}

/* ---------------- Sync ---------------- */

function SyncSection() {
  const s = useSettings()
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
    s.set({ syncKey: key })
    await run(async () => {
      try {
        const r = await syncNow({ join })
        toast.success(r.pulled ? `同步完成，合并了 ${r.pulled} 条记录` : '同步已开启')
      } catch (e) {
        s.set({ syncKey: '' })
        throw e
      }
    })
  }

  return (
    <Section id="sync" icon={RefreshCw} title="多设备同步" desc="端到端加密：数据在你的设备上加密后才上传，服务器只保存无法解读的密文。AI 对话和 API Key 不同步。">
      {s.syncKey ? (
        <div className="space-y-3">
          <div className="flex items-center gap-3 rounded-xl bg-surface-2 px-3.5 py-3">
            <span className={clsx('size-2 shrink-0 rounded-full', state.state === 'error' ? 'bg-expense' : state.state === 'syncing' ? 'bg-warn' : 'bg-income')} />
            <div className="min-w-0 flex-1 text-[13px]">
              <div className="font-medium">{state.state === 'syncing' ? '正在同步…' : state.state === 'error' ? '同步出错' : '同步已开启'}</div>
              <div className="truncate text-[12px] text-muted">{state.error ?? (s.syncLastAt ? `上次同步 ${dayjs(s.syncLastAt).fromNow()} · 云端版本 ${s.syncVersion}` : '尚未同步')}</div>
            </div>
            <Button size="sm" variant="secondary" loading={busy} onClick={() => run(syncNow, '已同步')}>
              {!busy && <RefreshCw className="size-4" />} 立即同步
            </Button>
          </div>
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
          <p className="text-[12px] leading-relaxed text-muted">请妥善保存同步密钥：它是解密数据的唯一凭证，丢失后无法找回云端数据（本机数据不受影响）。不要把它发给别人。</p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="ghost" onClick={async () => (await confirmDialog({ title: '在这台设备停用同步？', detail: '本机数据保留，云端数据也保留，其他设备不受影响。' })) && run(disableSync, '已停用同步')}>
              在此设备停用
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="text-expense"
              onClick={async () =>
                (await confirmDialog({ title: '删除云端数据？', detail: '会删除服务器上的加密副本，并在这台设备停用同步。所有设备的本地数据都不受影响。', danger: true, okText: '删除' })) &&
                run(deleteCloudCopy, '云端数据已删除')
              }
            >
              删除云端数据
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          <div className="grid gap-2 sm:grid-cols-2">
            <button onClick={() => setNewKey(generateSyncKey())} className="rounded-xl border border-line p-3.5 text-left transition hover:border-line-strong">
              <div className="text-[14px] font-medium">第一台设备：开启同步</div>
              <div className="mt-0.5 text-[12px] text-muted">生成一个同步密钥，并上传加密数据</div>
            </button>
            <button onClick={() => setJoinOpen(true)} className="rounded-xl border border-line p-3.5 text-left transition hover:border-line-strong">
              <div className="text-[14px] font-medium">加入已有同步</div>
              <div className="mt-0.5 text-[12px] text-muted">输入另一台设备上的同步密钥</div>
            </button>
          </div>
          <p className="text-[12px] leading-relaxed text-muted">两台设备的数据会自动合并，之后每次改动都会在几秒内同步。</p>
        </div>
      )}

      <Sheet open={!!newKey} onClose={() => setNewKey(null)} title="你的同步密钥">
        {newKey && (
          <div className="space-y-4">
            <div className="rounded-xl bg-surface-2 p-4 text-center font-mono text-[17px] font-semibold tracking-wide break-all">{newKey}</div>
            <p className="text-[13px] leading-relaxed text-fg-2">把它保存到安全的地方（例如密码管理器）。在其他设备的「设置 › 多设备同步 › 加入已有同步」输入它即可。密钥只保存在你的设备上，丢失后无法找回云端数据。</p>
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
                我已保存，开启同步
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

/* ---------------- Data ---------------- */

function DataSection() {
  const billRef = useRef<HTMLInputElement>(null)
  const backupRef = useRef<HTMLInputElement>(null)
  const cats = useCategories()
  const [preview, setPreview] = useState<{ source: string; drafts: TxDraft[]; skipped: number; dup: number } | null>(null)
  const [busy, setBusy] = useState(false)
  const defaultAccountId = useSettings((s) => s.defaultAccountId)

  async function onBill(f: File) {
    try {
      const r = await parseBillFile(f, cats, await buildHistory())
      const fresh = await dedupe(r.drafts)
      setPreview({ source: r.source, drafts: fresh, skipped: r.skipped, dup: r.drafts.length - fresh.length })
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  return (
    <Section id="data" icon={Database} title="数据" desc="定期导出备份，换设备或清理浏览器前一定要备份哦。">
      <input ref={billRef} type="file" accept=".csv,text/csv" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) onBill(f); e.target.value = '' }} />
      <input
        ref={backupRef}
        type="file"
        accept=".json,application/json"
        hidden
        onChange={async (e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (!f) return
          const replace = await confirmDialog({ title: '恢复备份', detail: '「覆盖」会清空当前数据后恢复；取消则合并（相同 id 的记录会被备份覆盖）。', okText: '覆盖恢复', danger: true })
          try {
            const n = await importBackup(f, replace ? 'replace' : 'merge')
            toast.success(`已恢复 ${n} 笔账目`)
          } catch (err) {
            toast.error((err as Error).message)
          }
        }}
      />
      <div className="grid grid-cols-2 gap-2">
        <DataBtn icon={FileSpreadsheet} title="导入微信/支付宝" desc="账单 CSV 文件" onClick={() => billRef.current?.click()} />
        <DataBtn icon={Download} title="导出 CSV" desc="可用 Excel 打开" onClick={exportCSV} />
        <DataBtn icon={Upload} title="完整备份" desc="导出 JSON" onClick={exportBackup} />
        <DataBtn icon={RefreshCw} title="恢复备份" desc="从 JSON 导入" onClick={() => backupRef.current?.click()} />
      </div>
      <details className="mt-3 rounded-xl bg-surface-2 px-3.5 py-2.5 text-[12.5px] text-fg-2">
        <summary className="cursor-pointer font-medium">如何导出微信 / 支付宝账单？</summary>
        <div className="mt-2 space-y-1.5 leading-relaxed">
          <p><b>支付宝</b>：我的 → 账单 → 右上角 ··· → 开具交易流水证明 → 用于个人对账 → 发送到邮箱，解压得到 CSV。</p>
          <p><b>微信</b>：我 → 服务 → 钱包 → 账单 → 常见问题 → 下载账单 → 用于个人对账，邮件附件为 xlsx，用 Excel/WPS 另存为 CSV 即可导入。</p>
          <p>重复账目会被自动跳过。也可以直接把账单截图丢给 AI 识别。</p>
        </div>
      </details>
      <div className="mt-3 flex gap-2">
        <Button
          size="sm"
          variant="ghost"
          loading={busy}
          onClick={async () => {
            setBusy(true)
            const n = await loadDemo()
            setBusy(false)
            toast.success(`已加载 ${n} 条示例数据`)
          }}
        >
          加载示例数据
        </Button>
        <Button
          size="sm"
          variant="ghost"
          className="text-expense"
          onClick={async () => {
            if (await confirmDialog({ title: '清空所有账目？', detail: '将删除全部账目、心愿、订阅、对话和报告（分类、账户与设置保留）。此操作不可撤销，建议先备份。', okText: '全部清空', danger: true })) {
              await clearAll()
              toast.success('已清空')
            }
          }}
        >
          <Trash2 className="size-4" /> 清空数据
        </Button>
      </div>

      <Sheet open={!!preview} onClose={() => setPreview(null)} title={`导入${preview?.source ?? ''}账单`} wide>
        {preview && (
          <>
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl bg-surface-2 p-3"><div className="num text-[20px] font-bold">{preview.drafts.length}</div><div className="text-[12px] text-muted">待导入</div></div>
              <div className="rounded-xl bg-surface-2 p-3"><div className="num text-[20px] font-bold">{preview.dup}</div><div className="text-[12px] text-muted">已存在</div></div>
              <div className="rounded-xl bg-surface-2 p-3"><div className="num text-[20px] font-bold">{preview.skipped}</div><div className="text-[12px] text-muted">跳过</div></div>
            </div>
            <div className="mt-3 max-h-72 space-y-1 overflow-y-auto">
              {preview.drafts.slice(0, 100).map((d, i) => {
                const c = cats.find((x) => x.id === d.categoryId)
                return (
                  <div key={i} className="flex items-center gap-2.5 rounded-xl px-1 py-1.5 text-[13px]">
                    <CategoryIcon icon={c?.icon} color={c?.color} size="sm" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate">{d.note || c?.name}</div>
                      <div className="text-[11.5px] text-muted">{d.date} {d.time} · {c?.name ?? '其他'}</div>
                    </div>
                    <span className={clsx('num font-semibold', d.type === 'income' && 'text-income')}>{fmt(d.type === 'income' ? d.amount : -d.amount, { sign: d.type === 'income' })}</span>
                  </div>
                )
              })}
              {preview.drafts.length > 100 && <div className="py-2 text-center text-[12px] text-muted">…还有 {preview.drafts.length - 100} 笔</div>}
            </div>
            <Button
              variant="primary"
              size="lg"
              className="mt-4 w-full"
              disabled={!preview.drafts.length}
              onClick={async () => {
                await addTxs(preview.drafts, { accountId: defaultAccountId })
                toast.success(`已导入 ${preview.drafts.length} 笔`)
                setPreview(null)
              }}
            >
              导入 {preview.drafts.length} 笔
            </Button>
          </>
        )}
      </Sheet>
    </Section>
  )
}

function DataBtn({ icon: Icon, title, desc, onClick }: { icon: typeof User; title: string; desc: string; onClick: () => void }) {
  return (
    <button onClick={onClick} className="flex items-center gap-3 rounded-xl border border-line p-3 text-left transition hover:border-line-strong hover:bg-surface-2">
      <Icon className="size-5 shrink-0 text-fg-2" />
      <div className="min-w-0">
        <div className="truncate text-[13.5px] font-semibold">{title}</div>
        <div className="truncate text-[11.5px] text-muted">{desc}</div>
      </div>
    </button>
  )
}

function About() {
  return (
    <Card className="p-5 text-center">
      <img src="/favicon.svg" alt="" className="mx-auto size-10 rounded-lg" />
      <div className="mt-2 text-[15px] font-semibold">Penny 记账 v1.0</div>
      <div className="mt-1 text-[12px] leading-relaxed text-muted">本地优先 · 数据不出浏览器<br />可安装为 App：浏览器菜单 → 添加到主屏幕 / 安装应用</div>
      <div className="mt-2 flex items-center justify-center gap-1 text-[11.5px] text-muted">
        <Code2 className="size-3.5" /> Astrum Studio
      </div>
    </Card>
  )
}
