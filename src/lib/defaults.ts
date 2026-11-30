import type { Account, Category } from './db'
import { db, setMeta, getMeta } from './db'

type C = Omit<Category, 'order' | 'type'>

const EXPENSE: C[] = [
  { id: 'food', name: '三餐', icon: 'Utensils', color: '#cc6a3d', keywords: ['食堂', '饭', '面', '粉', '麻辣烫', '盖饭', '米线', '饺子', '快餐', '餐'] },
  { id: 'takeout', name: '外卖', icon: 'Package', color: '#c9932a', keywords: ['外卖', '美团', '饿了么', '配送'] },
  { id: 'drink', name: '奶茶咖啡', icon: 'CupSoda', color: '#c06c90', keywords: ['奶茶', '咖啡', '瑞幸', '星巴克', '蜜雪', '喜茶', '茶百道', '古茗', '霸王茶姬', '库迪', '饮料', '可乐', '果茶'] },
  { id: 'snack', name: '零食水果', icon: 'Apple', color: '#a85446', keywords: ['零食', '水果', '超市', '便利店', '小卖部', '面包', '蛋糕', '冰淇淋', '雪糕', '辣条'] },
  { id: 'transport', name: '交通', icon: 'Bus', color: '#3d72b8', keywords: ['公交', '地铁', '打车', '滴滴', '出租', '高铁', '火车', '车票', '机票', '共享单车', '哈啰', '青桔', '加油', '曹操'] },
  { id: 'study', name: '学习', icon: 'GraduationCap', color: '#6b5fb8', keywords: ['教材', '书', '课本', '打印', '复印', '文具', '笔', '网课', '考试', '报名', '四六级', '考研', '学费', '资料', '论文', '知网'] },
  { id: 'shopping', name: '网购', icon: 'ShoppingBag', color: '#24937c', keywords: ['淘宝', '京东', '拼多多', '天猫', '网购', '抖音商城', '闲鱼'] },
  { id: 'daily', name: '日用', icon: 'ShoppingCart', color: '#3b8046', keywords: ['日用', '洗发', '沐浴', '牙膏', '纸巾', '洗衣', '洗衣液', '宿舍用品', '生活用品', '洗澡', '热水'] },
  { id: 'fun', name: '娱乐', icon: 'Clapperboard', color: '#7b62a8', keywords: ['电影', 'KTV', '唱歌', '剧本杀', '密室', '桌游', '演唱会', '展览', '门票', '网吧', '台球'] },
  { id: 'game', name: '游戏', icon: 'Gamepad2', color: '#4f68a8', keywords: ['游戏', '充值', 'steam', 'Steam', '原神', '王者', '皮肤', '月卡', 'switch', 'Switch'] },
  { id: 'social', name: '聚餐社交', icon: 'Users', color: '#b8604e', keywords: ['聚餐', '请客', '聚会', '火锅', '烧烤', '团建', 'AA', '礼物', '生日'] },
  { id: 'sub', name: '会员订阅', icon: 'Repeat', color: '#3a8a96', keywords: ['会员', '订阅', '大会员', 'VIP', 'vip', '网易云', 'QQ音乐', '爱奇艺', '腾讯视频', '优酷', 'ChatGPT', 'iCloud', '网盘'] },
  { id: 'phone', name: '话费网费', icon: 'Smartphone', color: '#4f8f8f', keywords: ['话费', '流量', '网费', '宽带', '校园网'] },
  { id: 'clothes', name: '服饰美妆', icon: 'Shirt', color: '#b0708e', keywords: ['衣服', '鞋', '裤', '外套', '化妆', '口红', '护肤', '面膜', '理发', '剪头'] },
  { id: 'housing', name: '住宿水电', icon: 'Home', color: '#7d746b', keywords: ['房租', '住宿', '水电', '电费', '水费', '宿舍费'] },
  { id: 'health', name: '医疗', icon: 'HeartPulse', color: '#3f8a5a', keywords: ['药', '医院', '看病', '挂号', '校医院', '体检'] },
  { id: 'sport', name: '运动', icon: 'Dumbbell', color: '#6f8a3a', keywords: ['健身', '游泳', '羽毛球', '球拍', '跑步', '运动', '篮球', '瑜伽'] },
  { id: 'travel', name: '旅行', icon: 'Plane', color: '#3f7fa8', keywords: ['旅游', '旅行', '酒店', '民宿', '景点'] },
  { id: 'digital', name: '数码', icon: 'Laptop', color: '#6b6b72', keywords: ['电脑', '耳机', '键盘', '鼠标', '数据线', '充电器', '手机壳'] },
  { id: 'other-e', name: '其他', icon: 'Tag', color: '#8f8a84', keywords: [] },
]

/** Default sub-categories of 三餐 (parentId 'food'). */
export const MEAL_CHILDREN: Omit<Category, 'order' | 'type' | 'color' | 'parentId'>[] = [
  { id: 'breakfast', name: '早餐', icon: 'Coffee', keywords: ['早餐', '早饭', '早点', '包子', '豆浆', '油条', '煎饼', '鸡蛋饼'] },
  { id: 'lunch', name: '午餐', icon: 'Utensils', keywords: ['午餐', '午饭', '中饭', '中午'] },
  { id: 'dinner', name: '晚餐', icon: 'Soup', keywords: ['晚餐', '晚饭', '晚上吃'] },
  { id: 'supper', name: '夜宵', icon: 'Pizza', keywords: ['夜宵', '宵夜', '夜市'] },
]

const INCOME: C[] = [
  { id: 'allowance', name: '生活费', icon: 'HandCoins', color: '#3b8046', keywords: ['生活费', '爸妈', '家里', '妈妈', '爸爸', '老妈', '老爸'] },
  { id: 'parttime', name: '兼职', icon: 'Briefcase', color: '#3d72b8', keywords: ['兼职', '家教', '实习', '工资', '打工', '稿费', '接单'] },
  { id: 'scholarship', name: '奖助学金', icon: 'Award', color: '#c9932a', keywords: ['奖学金', '助学金', '补助', '奖金', '比赛'] },
  { id: 'redpacket', name: '红包', icon: 'Gift', color: '#a85446', keywords: ['红包', '压岁钱', '转账收款'] },
  { id: 'refund', name: '退款', icon: 'RotateCcw', color: '#24937c', keywords: ['退款', '退货', '返现'] },
  { id: 'invest', name: '理财', icon: 'TrendingUp', color: '#6b5fb8', keywords: ['理财', '利息', '余额宝', '基金', '收益'] },
  { id: 'secondhand', name: '二手', icon: 'Coins', color: '#cc6a3d', keywords: ['闲鱼', '二手', '卖出'] },
  { id: 'other-i', name: '其他', icon: 'Tag', color: '#8f8a84', keywords: [] },
]

const ACCOUNTS: Omit<Account, 'order'>[] = [
  { id: 'wechat', name: '微信', kind: 'wechat', icon: 'Smile', color: '#3b8046', initial: 0 },
  { id: 'alipay', name: '支付宝', kind: 'alipay', icon: 'Wallet', color: '#3d72b8', initial: 0 },
  { id: 'campus', name: '校园卡', kind: 'campus', icon: 'School', color: '#cc6a3d', initial: 0 },
  { id: 'bank', name: '银行卡', kind: 'bank', icon: 'Landmark', color: '#6b5fb8', initial: 0 },
  { id: 'cash', name: '现金', kind: 'cash', icon: 'Banknote', color: '#c9932a', initial: 0 },
  { id: 'huabei', name: '花呗/信用', kind: 'credit', icon: 'CreditCard', color: '#c06c90', initial: 0 },
  { id: 'yuebao', name: '余额宝', kind: 'invest', icon: 'TrendingUp', color: '#c9932a', initial: 0 },
  { id: 'lingqiantong', name: '零钱通', kind: 'invest', icon: 'Coins', color: '#3b8046', initial: 0 },
]

export const TRANSFER_CATEGORY = 'transfer'

export async function ensureSeed() {
  const seeded = await getMeta('seeded', false)
  if (seeded) return
  await db.transaction('rw', db.categories, db.accounts, db.meta, async () => {
    if ((await db.categories.count()) === 0) {
      await db.categories.bulkPut([
        ...EXPENSE.map((c, i) => ({ ...c, type: 'expense' as const, order: i })),
        ...MEAL_CHILDREN.map((c, i) => ({ ...c, type: 'expense' as const, parentId: 'food', color: '#cc6a3d', order: 100 + i })),
        ...INCOME.map((c, i) => ({ ...c, type: 'income' as const, order: i })),
      ])
    }
    if ((await db.accounts.count()) === 0) {
      await db.accounts.bulkPut(ACCOUNTS.map((a, i) => ({ ...a, order: i })))
    }
    await setMeta('seeded', true)
    // no budget until the user picks one (first-run setup or 规划)
  })
}
