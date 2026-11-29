# Penny 记账

> 本地优先、为学生设计的记账网站，可接入你自己的 AI —— **penny.astrumstudio.top**
>
> Astrum Studio

数据、API Key、AI 请求全部只在你的浏览器里：账本存在 IndexedDB，Key 存在 localStorage，AI 请求由浏览器直接发往你选择的模型服务商，没有任何后端。

## 功能

**记账**
- 计算器键盘（支持 `12+8-3`）、键盘快捷输入、「再记一笔」连记
- 智能分类：根据备注关键词 + 你的历史习惯自动选分类（本地，不耗 Token）
- 支出 / 收入 / 转账（如：银行卡 → 校园卡充值），`#标签`
- 多账户：微信、支付宝、校园卡、银行卡、现金、花呗，余额校准
- 周期账：会员订阅、话费、生活费，到期自动记账
- 导入微信 / 支付宝账单 CSV（自动识别、去重、分类）

**AI（自带 Key，支持 DeepSeek / 通义千问 / 智谱 / 硅基流动 / Kimi / Claude / OpenAI / Gemini / OpenRouter / Ollama / 任意 OpenAI 兼容接口）**
- 一句话记多笔：「早饭6 午饭食堂14 晚上和室友火锅AA 68」
- 截图识别：微信/支付宝支付截图、账单列表、外卖订单、小票，粘贴或拖入即可
- AI 助手（Agent）：11 个工具直接读写账本 —— 查账、统计对比、记账、改账、删账（需确认）、设预算、建心愿、建订阅；所有写操作一键撤销；展示思考过程
- AI 洞察：首页自动生成 3 条个性化洞察
- AI 月报：消费结构、拿铁因子、下月行动计划与预算建议（流式生成，自动保存）
- 三种语气：温和 / 专业 / 严格
- 未配置 AI 时，一句话记账自动降级为本地规则解析

**学生向**
- 「今天还能花多少」：按剩余预算和剩余天数实时计算
- 账期起始日：按生活费到账日切分月份（如每月 5 号 ~ 下月 4 号）
- 分类预算（外卖、奶茶…）、攒钱心愿（每天需存多少）、预算节奏曲线

**体验**
- 浅色 / 深色 / 跟随系统，6 种低饱和主题色（墨、松、靛、砖、赭、梅）；手机端底部导航 + 底部弹出面板，桌面端侧边栏
- PWA：可安装到桌面/主屏幕，离线可用
- `⌘K` 命令面板、`N` 记一笔、`A` AI 记账、`/` AI 助手
- 隐藏金额、JSON 完整备份/恢复、CSV 导出、示例数据
- 记账后预算用到 80% / 100% 时即时提醒（总预算与分类预算）
- 手机端账目左滑删除（可撤销）；长时间未备份时首页提醒
- AI 对话出错可一键重试

## 部署到 Cloudflare Pages

1. 推送到 GitHub 仓库
2. Cloudflare 控制台 → Workers & Pages → 创建 → Pages → 连接到 Git，选择仓库
3. 构建设置：
   - 框架预设：`Vite`（或 None）
   - 构建命令：`npm run build`
   - 输出目录：`dist`
   - 环境变量（可选）：`NODE_VERSION = 22`
4. 部署完成后 → 自定义域 → 添加 `penny.astrumstudio.top`（域名在 Cloudflare 托管时会自动添加 CNAME）

SPA 路由由 Cloudflare Pages 自动处理（没有 404.html 时自动回退到 index.html）。`public/_headers` 配置了严格的内容安全策略（CSP，禁止内联与第三方脚本，`connect-src` 放开以便直连任意 AI 服务商）、HSTS 与静态资源长缓存。第三方库被拆成独立分包，应用更新时不会让它们的缓存失效。

## 本地开发

```bash
npm install
npm run dev        # 开发
npm run typecheck  # 类型检查
npm run build      # 构建到 dist/
```

技术栈：React 19 · TypeScript · Vite · Tailwind CSS v4 · Motion · Recharts · Dexie (IndexedDB) · Zustand · Anthropic SDK

## 关于 AI 与跨域（CORS）

浏览器直连要求服务商允许跨域请求。如遇「网络请求失败」，可换一个服务商，或在「Base URL」填入一个支持 CORS 的 OpenAI 兼容中转地址。Ollama 本地模型需以 `OLLAMA_ORIGINS=*` 启动。

## 目录

```
src/
  lib/ai/        AI 适配器（OpenAI 兼容 / Anthropic）、Agent 工具、上下文与提示词、识别与月报
  lib/           数据库、统计、记账逻辑、导入导出、示例数据
  components/    记账面板、AI 记账、图表、布局、命令面板、UI 组件
  pages/         首页、明细、统计、AI 助手、规划、设置
```
