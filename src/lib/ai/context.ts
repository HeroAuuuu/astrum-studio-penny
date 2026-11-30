import { budgetView } from '../budget'
import { db, getMeta, type Category } from '../db'
import { currentPeriodKey, dayjs, periodOf, round2, today } from '../format'
import { summarize, periodProgress } from '../stats'
import { netByPerson } from '../debts'
import { getMemory } from './memory'
import { useSettings } from '../../store/settings'

function catTree(cats: Category[], type: Category['type']) {
  const of = cats.filter((c) => c.type === type && !c.hidden)
  return of
    .filter((c) => !c.parentId)
    .map((c) => {
      const kids = of.filter((k) => k.parentId === c.id)
      return `${c.id}: ${c.name}${c.budget ? `(预算${c.budget})` : ''}${kids.length ? ` [${kids.map((k) => `${k.id}: ${k.name}`).join('，')}]` : ''}`
    })
    .join('；')
}

export async function buildContext() {
  const [cats, accs] = await Promise.all([db.categories.orderBy('order').toArray(), db.accounts.orderBy('order').toArray()])
  const p = periodOf(currentPeriodKey())
  const txs = await db.transactions.where('date').between(p.start, p.end, true, true).toArray()
  const s = summarize(txs)
  const budget = await getMeta<number>('budget.total', 0)
  const prog = periodProgress(p)
  const bv = budgetView(budget, txs, await db.recurring.toArray(), p)
  const left = budget ? bv.left : null
  const { nickname, defaultAccountId, monthStartDay } = useSettings.getState()
  const debts = netByPerson(await db.debts.toArray())

  const lines = [
    `今天：${today()}（${dayjs().format('dddd')}），当前时间 ${dayjs().format('HH:mm')}`,
    `当前账期：${p.start} ~ ${p.end}${monthStartDay !== 1 ? `（每月 ${monthStartDay} 号开始，通常是生活费到账日）` : ''}，已过 ${prog.elapsed} 天，剩 ${prog.remaining} 天`,
    `本期：支出 ${s.expense}，收入 ${s.income}，结余 ${s.balance}，共 ${s.count} 笔`,
    budget
      ? `月预算 ${budget}（只管日常开销，不含自动记账的固定支出）：日常已花 ${bv.spent}，剩余 ${left}，剩余每日可花约 ${prog.remaining ? round2(Math.max(left!, 0) / prog.remaining) : 0}；固定支出本期已扣 ${bv.fixedSpent}、待扣 ${bv.fixedPending}`
      : `尚未设置月预算；固定支出本期已扣 ${bv.fixedSpent}、待扣 ${bv.fixedPending}`,
    nickname ? `用户昵称：${nickname}` : '',
    debts.length ? '未结清往来：' + debts.slice(0, 8).map(([p, v]) => (v > 0 ? `${p} 欠用户 ${v}` : `用户欠 ${p} ${-v}`)).join('，') : '',
    '',
    '支出分类（id: 名称，[] 内为子分类，记账时优先选最具体的子分类）：' + catTree(cats, 'expense'),
    '收入分类（id: 名称）：' + catTree(cats, 'income'),
    '账户（id: 名称）：' + accs.filter((a) => !a.archived).map((a) => `${a.id}: ${a.name}`).join('，') + `；默认账户 ${defaultAccountId}`,
  ]
  return lines.filter((l) => l !== undefined).join('\n')
}

const PERSONA = {
  buddy: '你是 Penny，用户的记账搭子和省钱好朋友。语气自然、温和、简洁，像一个靠谱的朋友。用户是一名大学生，预算有限，你懂学生的生活：食堂、外卖、奶茶、社团、考试、兼职、生活费。',
  pro: '你是 Penny，一名专业、克制的个人财务顾问。用户是一名大学生。回答精确、结构化、数据驱动。',
  strict: '你是 Penny，一位严格但关心用户的"省钱教练"。用户是大学生。看到不合理消费会直接、毒舌但不刻薄地指出来，并给出可执行的改进办法。',
}

export function personaPrompt() {
  return PERSONA[useSettings.getState().aiPersona] ?? PERSONA.buddy
}

export async function agentSystemPrompt(opts: { summary?: string } = {}) {
  const [ctx, memory] = await Promise.all([buildContext(), getMemory()])
  const mem = memory.length ? memory.map((m, i) => `${i + 1}. ${m}`).join('\n') : '（暂无）'
  return `${personaPrompt()}

你运行在一个纯本地的记账网页应用 "Penny" 里，能通过工具直接读写用户的账本（数据存在用户浏览器的 IndexedDB 中）。

## 账本上下文
${ctx}

## 工作方式
- 一律使用简体中文回答。金额单位为人民币元。
- 不要使用任何 emoji、颜文字或装饰性符号；语气平实，不要客套和夸张的感叹。
- 回答关于花销/收入的问题前，先用工具查询真实数据，绝不编造数字。可以连续调用多个工具。
- 用户描述了一笔或多笔消费/收入（如"中午食堂12 奶茶15"），直接调用 add_transactions 记账，不需要再确认；日期按"今天/昨天/周一"等相对今天推算；分类和账户从上面的 id 中选择最合适的，备注保留用户原话中的关键信息（如店名、物品）。
- 借钱、垫付、AA 用 add_debt / settle_debt；AA 时用户只承担自己那份为支出。
- 删除账目必须调用 delete_transactions（应用会弹窗让用户确认）。修改用 update_transaction。
- 记完账后用一两句话确认，并在有意义时补一句当月预算情况（如"本月还剩 ¥xxx，每天可花 ¥xx"）。
- 做分析时善用 Markdown：小标题、列表、表格；数字要具体；给出针对学生、可立刻执行的建议（如食堂替代外卖、奶茶频率、学生优惠、二手教材、兼职思路）。
- 不确定用户意图时简短追问。保持回答紧凑，不要长篇大论。

## 对话与记忆
- 历史消息中「〔本轮已执行：…〕」是你之前实际调用过的工具及结果（含账目 id）。用户说"刚才那笔/上面那几笔"时，优先使用这些 id，必要时再用 query_transactions 核对，不要重复记账。
- 带「[日期 时间]」前缀的消息来自更早的日子，其中的"今天/昨天"以那条消息的日期为准；当前日期见上方账本上下文。
- 当用户透露长期有用的信息（生活费金额与到账日、预算偏好、目标、固定习惯、希望的称呼或回答风格）时，调用 remember 记下来；用户要求忘记时调用 forget。不要把一次性的账目记进长期记忆。

## 关于用户的长期记忆（所有对话共享）
${mem}${opts.summary ? `\n\n## 本次对话较早部分的摘要\n${opts.summary}` : ''}`
}
