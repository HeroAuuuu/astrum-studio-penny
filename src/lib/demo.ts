import { db, setMeta, uid, type Transaction } from './db'
import { dayjs, toTs } from './format'

const R = (a: number, b: number) => Math.round((a + Math.random() * (b - a)) * 2) / 2
const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)]

/** Generates ~3 months of realistic student spending for trying the app out. */
export async function loadDemo() {
  const txs: Transaction[] = []
  const now = Date.now()
  const add = (date: string, time: string, type: Transaction['type'], amount: number, categoryId: string, accountId: string, note: string, tags: string[] = []) =>
    txs.push({ id: uid(), type, amount, categoryId, accountId, date, time, ts: toTs(date, time), note, tags, source: 'manual', createdAt: now, updatedAt: now })

  const end = dayjs()
  const start = end.subtract(2, 'month').startOf('month')
  for (let d = start; !d.isAfter(end, 'day'); d = d.add(1, 'day')) {
    const ds = d.format('YYYY-MM-DD')
    const wk = d.day()
    if (d.date() === 1) add(ds, '10:00', 'income', 2000, 'allowance', 'bank', '生活费')
    if (d.date() === 1) add(ds, '10:30', 'transfer', 300, 'transfer', 'bank', '校园卡充值')
    if (d.date() === 15) add(ds, '09:00', 'expense', 25, 'sub', 'alipay', 'B站大会员')
    if (d.date() === 20) add(ds, '09:00', 'expense', 30, 'phone', 'wechat', '话费')
    if (Math.random() < 0.85) add(ds, '07:4' + Math.floor(Math.random() * 9), 'expense', R(4, 9), 'breakfast', 'campus', pick(['食堂早餐', '包子豆浆', '煎饼果子']))
    if (Math.random() < 0.7) add(ds, '12:1' + Math.floor(Math.random() * 9), 'expense', R(11, 18), 'lunch', 'campus', pick(['食堂午饭', '二食堂盖饭', '麻辣烫', '黄焖鸡']))
    else add(ds, '12:05', 'expense', R(18, 32), 'takeout', 'wechat', pick(['美团外卖', '饿了么 炸鸡', '美团 螺蛳粉']))
    if (Math.random() < 0.6) add(ds, '18:2' + Math.floor(Math.random() * 9), 'expense', R(12, 20), 'dinner', 'campus', pick(['食堂晚饭', '三食堂', '拌饭']))
    else if (Math.random() < 0.5) add(ds, '19:10', 'expense', R(20, 35), 'takeout', 'alipay', pick(['饿了么', '美团 烧烤', '美团 汉堡']))
    if (Math.random() < (wk === 0 || wk === 6 ? 0.6 : 0.35)) add(ds, '15:30', 'expense', R(9, 19), 'drink', 'wechat', pick(['瑞幸', '蜜雪冰城', '茶百道', '霸王茶姬', '库迪']))
    if (Math.random() < 0.25) add(ds, '21:00', 'expense', R(5, 25), 'snack', 'wechat', pick(['便利店', '超市零食', '水果']))
    if (Math.random() < 0.12) add(ds, '14:00', 'expense', R(30, 180), 'shopping', 'huabei', pick(['淘宝 衣服', '拼多多 日用', '京东 耳机配件', '淘宝 宿舍收纳']))
    if (Math.random() < 0.1) add(ds, '10:00', 'expense', R(3, 30), 'transport', 'alipay', pick(['地铁', '滴滴打车', '公交', '哈啰单车']))
    if (Math.random() < 0.06) add(ds, '11:00', 'expense', R(5, 60), 'study', 'wechat', pick(['打印资料', '文具', '二手教材', '四六级报名']))
    if ((wk === 5 || wk === 6) && Math.random() < 0.3) add(ds, '19:30', 'expense', R(45, 120), 'social', 'wechat', pick(['和室友火锅', '社团聚餐', '烧烤 AA', '剧本杀']), ['室友'])
    if (wk === 6 && Math.random() < 0.15) add(ds, '20:00', 'expense', R(35, 80), 'fun', 'alipay', pick(['电影', 'KTV', '密室逃脱']))
    if (Math.random() < 0.04) add(ds, '22:00', 'expense', R(6, 68), 'game', 'alipay', pick(['原神月卡', 'Steam 游戏', '王者皮肤']))
    if (Math.random() < 0.08) add(ds, '20:00', 'expense', R(8, 30), 'daily', 'wechat', pick(['洗衣液', '洗发水', '纸巾', '宿舍热水']))
    if (wk === 6 && Math.random() < 0.5) add(ds, '17:00', 'income', R(100, 200), 'parttime', 'wechat', '家教兼职')
    if (Math.random() < 0.03) add(ds, '12:00', 'income', R(5, 60), 'redpacket', 'wechat', '红包')
  }
  for (const t of txs) if (t.type === 'transfer') t.toAccountId = 'campus'
  await db.transactions.bulkAdd(txs)
  // give accounts realistic starting balances so nothing ends up negative
  const bal = new Map<string, number>()
  for (const t of txs) {
    const d = t.type === 'income' ? t.amount : -t.amount
    bal.set(t.accountId, (bal.get(t.accountId) ?? 0) + d)
    if (t.type === 'transfer' && t.toAccountId) bal.set(t.toAccountId, (bal.get(t.toAccountId) ?? 0) + t.amount)
  }
  for (const [id, b] of bal) {
    if (id === 'huabei') continue
    if (b < 0) await db.accounts.update(id, { initial: Math.round(-b + 80 + Math.random() * 400) })
  }
  await db.goals.bulkPut([
    { id: 'demo-g1', name: '寒假旅行', target: 3000, saved: 860, icon: 'Plane', color: '#3d72b8', deadline: dayjs().add(2, 'month').format('YYYY-MM-DD'), createdAt: now },
    { id: 'demo-g2', name: '换个新键盘', target: 499, saved: 320, icon: 'Laptop', color: '#6b5fb8', createdAt: now },
  ])
  await db.recurring.bulkPut([
    { id: 'demo-r1', name: 'B站大会员', type: 'expense', amount: 25, categoryId: 'sub', accountId: 'alipay', freq: 'monthly', nextDate: dayjs().date(15).add(dayjs().date() >= 15 ? 1 : 0, 'month').format('YYYY-MM-DD'), active: true },
    { id: 'demo-r2', name: '话费', type: 'expense', amount: 30, categoryId: 'phone', accountId: 'wechat', freq: 'monthly', nextDate: dayjs().date(20).add(dayjs().date() >= 20 ? 1 : 0, 'month').format('YYYY-MM-DD'), active: true },
  ])
  const { createDebt, repayDebt } = await import('./debts')
  await createDebt({ person: '小王', kind: 'owed', amount: 26, note: '火锅 AA', date: dayjs().subtract(3, 'day').format('YYYY-MM-DD'), accountId: 'wechat' })
  await createDebt({ person: '阿杰', kind: 'owed', amount: 15, note: '帮带奶茶', date: dayjs().subtract(1, 'day').format('YYYY-MM-DD'), accountId: 'wechat' })
  const lent = await createDebt({ person: '室友小李', kind: 'owe', amount: 50, note: '借的车费', date: dayjs().subtract(6, 'day').format('YYYY-MM-DD'), accountId: 'alipay' })
  await repayDebt(lent.id, 20)
  await db.categories.update('takeout', { budget: 300 })
  await db.categories.update('drink', { budget: 120 })
  await setMeta('budget.total', 2600)
  await setMeta('budget.everyday', true)
  return txs.length
}

export async function clearAll() {
  await Promise.all([db.transactions.clear(), db.goals.clear(), db.recurring.clear(), db.chats.clear(), db.reports.clear(), db.debts.clear()])
}
