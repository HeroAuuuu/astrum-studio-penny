import { db, type Category } from './db'
import { dayjs, round2 } from './format'
import { guessCategory } from './stats'
import type { TxDraft } from './tx'

/* ---------------- Backup ---------------- */

export async function exportBackup() {
  const data = {
    app: 'penny',
    version: 1,
    exportedAt: new Date().toISOString(),
    transactions: await db.transactions.toArray(),
    categories: await db.categories.toArray(),
    accounts: await db.accounts.toArray(),
    recurring: await db.recurring.toArray(),
    goals: await db.goals.toArray(),
    reports: await db.reports.toArray(),
    meta: await db.meta.toArray(),
    debts: await db.debts.toArray(),
  }
  download(`penny-backup-${dayjs().format('YYYYMMDD-HHmm')}.json`, JSON.stringify(data), 'application/json')
  await db.meta.put({ key: 'backup.last', value: Date.now() })
}

export async function importBackup(file: File, mode: 'merge' | 'replace') {
  const data = JSON.parse(await file.text())
  if (data.app !== 'penny') throw new Error('这不是 Penny 的备份文件')
  await db.transaction('rw', [db.transactions, db.categories, db.accounts, db.recurring, db.goals, db.reports, db.meta, db.debts], async () => {
    if (mode === 'replace') {
      await Promise.all([db.transactions.clear(), db.categories.clear(), db.accounts.clear(), db.recurring.clear(), db.goals.clear(), db.reports.clear(), db.meta.clear(), db.debts.clear()])
    }
    await db.transactions.bulkPut(data.transactions ?? [])
    await db.categories.bulkPut(data.categories ?? [])
    await db.accounts.bulkPut(data.accounts ?? [])
    await db.recurring.bulkPut(data.recurring ?? [])
    await db.goals.bulkPut(data.goals ?? [])
    await db.reports.bulkPut(data.reports ?? [])
    await db.meta.bulkPut(data.meta ?? [])
    await db.debts.bulkPut(data.debts ?? [])
  })
  return (data.transactions ?? []).length as number
}

export async function exportCSV() {
  const [txs, cats, accs] = await Promise.all([db.transactions.orderBy('ts').toArray(), db.categories.toArray(), db.accounts.toArray()])
  const cn = new Map(cats.map((c) => [c.id, c.name]))
  const an = new Map(accs.map((a) => [a.id, a.name]))
  const T = { expense: '支出', income: '收入', transfer: '转账' }
  const rows = [['日期', '时间', '类型', '金额', '分类', '账户', '转入账户', '备注', '标签', '原币', '原币金额', '汇率']]
  for (const t of txs)
    rows.push([t.date, t.time ?? '', T[t.type], String(t.amount), cn.get(t.categoryId) ?? '', an.get(t.accountId) ?? '', t.toAccountId ? an.get(t.toAccountId) ?? '' : '', t.note, t.tags.join(' '), t.fx?.cur ?? '', t.fx ? String(t.fx.amt) : '', t.fx ? String(t.fx.rate) : ''])
  const csv = '﻿' + rows.map((r) => r.map((c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(',')).join('\n')
  download(`penny-${dayjs().format('YYYYMMDD')}.csv`, csv, 'text/csv;charset=utf-8')
}

export function download(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.rel = 'noopener'
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/* ---------------- WeChat / Alipay CSV import ---------------- */

export function parseCSV(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cur = ''
  let q = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (q) {
      if (ch === '"' && text[i + 1] === '"') {
        cur += '"'
        i++
      } else if (ch === '"') q = false
      else cur += ch
    } else if (ch === '"') q = true
    else if (ch === ',') {
      row.push(cur.trim())
      cur = ''
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      row.push(cur.trim())
      rows.push(row)
      row = []
      cur = ''
    } else cur += ch
  }
  if (cur || row.length) {
    row.push(cur.trim())
    rows.push(row)
  }
  return rows.filter((r) => r.some(Boolean))
}

async function decode(file: File) {
  const buf = await file.arrayBuffer()
  const utf8 = new TextDecoder('utf-8').decode(buf)
  if (!utf8.includes('�')) return utf8
  return new TextDecoder('gbk').decode(buf)
}

const ALIPAY_CAT: Record<string, string> = {
  餐饮美食: 'food', 交通出行: 'transport', 日用百货: 'daily', 服饰装扮: 'clothes', 数码电器: 'digital',
  文化休闲: 'fun', 教育培训: 'study', 医疗健康: 'health', 充值缴费: 'phone', 酒店旅游: 'travel',
  运动户外: 'sport', 美容美发: 'clothes', 生活服务: 'daily', 住房物业: 'housing', 退款: 'refund',
  红包: 'redpacket', 转账红包: 'redpacket', 投资理财: 'invest', 收入: 'other-i',
}

export interface ImportResult {
  source: '微信' | '支付宝' | 'CSV'
  drafts: TxDraft[]
  skipped: number
}

export async function parseBillFile(file: File, cats: Category[], history?: Map<string, string>): Promise<ImportResult> {
  const rows = parseCSV(await decode(file))
  const hi = rows.findIndex((r) => r.some((c) => c.includes('交易时间')) && r.some((c) => c.includes('金额')))
  if (hi < 0) throw new Error('没有识别到账单表头（需要包含「交易时间」「金额」列）。微信账单请先把 xlsx 另存为 CSV。')
  const head = rows[hi].map((h) => h.replace(/\s/g, ''))
  const col = (...names: string[]) => head.findIndex((h) => names.some((n) => h.includes(n)))
  const iTime = col('交易时间')
  const iAmt = col('金额')
  const iDir = col('收/支', '收支')
  const iParty = col('交易对方')
  const iGoods = col('商品说明', '商品')
  const iKind = col('交易分类', '交易类型')
  const iPay = col('收/付款方式', '支付方式')
  const iStatus = col('交易状态', '当前状态')
  const isAlipay = head.some((h) => h.includes('交易分类')) || head.some((h) => h.includes('收/付款方式'))
  const isWechat = head.some((h) => h.includes('交易类型')) && head.some((h) => h.includes('当前状态'))
  const source = isAlipay ? '支付宝' : isWechat ? '微信' : 'CSV'
  const account = isAlipay ? 'alipay' : isWechat ? 'wechat' : undefined

  const drafts: TxDraft[] = []
  let skipped = 0
  for (const r of rows.slice(hi + 1)) {
    const time = r[iTime]
    const amt = parseFloat((r[iAmt] ?? '').replace(/[¥￥,\s]/g, ''))
    const dir = iDir >= 0 ? r[iDir] : ''
    const status = iStatus >= 0 ? r[iStatus] ?? '' : ''
    if (!time || !dayjs(time).isValid() || !(amt > 0) || /关闭|失败|撤销/.test(status)) {
      skipped++
      continue
    }
    const type = dir.includes('收入') ? 'income' : dir.includes('支出') ? 'expense' : null
    if (!type) {
      skipped++
      continue
    }
    const party = iParty >= 0 ? r[iParty] : ''
    const goods = iGoods >= 0 ? r[iGoods] : ''
    const kind = iKind >= 0 ? r[iKind] : ''
    const note = [party, goods].filter((x) => x && x !== '/' && x !== '无').join(' · ').slice(0, 50)
    const d = dayjs(time)
    let cat = guessCategory(`${party} ${goods}`, type, cats, history)
    if (!cat && ALIPAY_CAT[kind]) {
      const c = ALIPAY_CAT[kind]
      if (cats.find((x) => x.id === c && x.type === type)) cat = c
    }
    if (!cat && type === 'income' && /退款/.test(`${kind}${status}`)) cat = 'refund'
    if (!cat && type === 'income' && /红包/.test(kind)) cat = 'redpacket'
    const pay = iPay >= 0 ? r[iPay] : ''
    drafts.push({
      type,
      amount: round2(amt),
      categoryId: cat,
      accountId: /花呗|信用卡/.test(pay) ? 'huabei' : /银行|储蓄卡/.test(pay) && !/余额/.test(pay) ? 'bank' : account,
      date: d.format('YYYY-MM-DD'),
      time: d.format('HH:mm'),
      note,
      source: 'import',
    })
  }
  return { source, drafts, skipped }
}

/** Drop drafts that already exist (same date, time, amount, type). */
export async function dedupe(drafts: TxDraft[]) {
  if (!drafts.length) return drafts
  const dates = drafts.map((d) => d.date!).sort()
  const existing = await db.transactions.where('date').between(dates[0], dates[dates.length - 1], true, true).toArray()
  const keys = new Set(existing.map((t) => `${t.date}|${t.time}|${t.amount}|${t.type}`))
  return drafts.filter((d) => !keys.has(`${d.date}|${d.time}|${d.amount}|${d.type}`))
}

export async function fileToDataURL(file: File, maxSide = 1600): Promise<string> {
  const bmp = await createImageBitmap(file)
  const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height))
  const c = document.createElement('canvas')
  c.width = Math.round(bmp.width * scale)
  c.height = Math.round(bmp.height * scale)
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height)
  return c.toDataURL('image/jpeg', 0.85)
}
