import { useState } from 'react'
import { Copy, Zap } from 'lucide-react'
import { Section } from './SettingsParts'
import { Button, Segmented } from './ui'
import { toast } from './ui/overlay'
import { ADD_URL } from '../lib/incoming'

const isStandalone = () => matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true
const isAndroid = () => /Android/i.test(navigator.userAgent)

function Steps({ items }: { items: React.ReactNode[] }) {
  return (
    <ol className="space-y-2">
      {items.map((it, i) => (
        <li key={i} className="flex gap-2.5 text-[13px] leading-relaxed text-fg-2">
          <span className="num mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-fg text-[11px] font-semibold text-bg">{i + 1}</span>
          <span className="min-w-0">{it}</span>
        </li>
      ))}
    </ol>
  )
}

const Act = ({ children }: { children: React.ReactNode }) => <b className="rounded bg-surface-2 px-1 font-medium text-fg">{children}</b>

/** How to record without opening Penny: iOS 快捷指令 (back tap), Android share sheet, plain links for automations. */
export function AutoEntryGuide() {
  const [os, setOs] = useState<'ios' | 'android' | 'link'>(isAndroid() ? 'android' : 'ios')
  const [iosMode, setIosMode] = useState<'home' | 'safari'>(isStandalone() ? 'home' : 'safari')
  const copy = (t: string) => navigator.clipboard.writeText(t).then(() => toast.success('已复制'))

  return (
    <Section id="auto" icon={Zap} title="自动记账" desc="付完款不用打开 Penny 翻找：截图交给 AI 识别，自动整理成账目。配置了 AI 效果最好，没配置时按规则识别简单的金额和备注。">
      <Segmented
        layoutId="auto-os"
        value={os}
        onChange={setOs}
        options={[
          { value: 'ios', label: 'iPhone' },
          { value: 'android', label: '安卓' },
          { value: 'link', label: '链接' },
        ]}
      />

      {os === 'ios' && (
        <div className="mt-4 space-y-4">
          <p className="text-[13px] leading-relaxed text-fg-2">
            效果：付款成功页面上 <b className="text-fg">轻点手机背面两下</b>，自动截屏、识别文字，交给 Penny 记账。需要 iPhone 8 及以上、iOS 14 及以上。
          </p>
          <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
            <span className="text-muted">你平时怎么打开 Penny？</span>
            <Segmented
              layoutId="auto-ios"
              value={iosMode}
              onChange={setIosMode}
              options={[
                { value: 'home', label: '主屏幕图标' },
                { value: 'safari', label: 'Safari' },
              ]}
            />
          </div>
          <div className="rounded-xl bg-surface-2/60 p-3.5">
            <div className="mb-2.5 text-[13px] font-semibold">第一步：在「快捷指令」App 里新建一个快捷指令</div>
            {iosMode === 'safari' ? (
              <Steps
                items={[
                  <>添加操作 <Act>截屏</Act></>,
                  <>添加 <Act>从图像中提取文本</Act>，图像选上一步的「截屏」</>,
                  <>添加 <Act>URL 编码</Act>，内容选「提取的文本」</>,
                  <>
                    添加 <Act>打开 URL</Act>，地址填下面这段，再在末尾插入变量「URL 编码的文本」
                    <div className="mt-1.5 flex items-center gap-2">
                      <code className="min-w-0 flex-1 truncate rounded-lg bg-surface px-2 py-1 text-[12px]">{ADD_URL}</code>
                      <Button size="sm" variant="secondary" onClick={() => copy(ADD_URL)}>
                        <Copy className="size-3.5" /> 复制
                      </Button>
                    </div>
                  </>,
                  <>把快捷指令命名为「Penny 记账」</>,
                ]}
              />
            ) : (
              <>
                <Steps
                  items={[
                    <>添加操作 <Act>截屏</Act></>,
                    <>添加 <Act>从图像中提取文本</Act>，图像选上一步的「截屏」</>,
                    <>添加 <Act>拷贝至剪贴板</Act>，内容选「提取的文本」</>,
                    <>添加 <Act>显示通知</Act>，内容写「已识别，打开 Penny 点粘贴」</>,
                    <>把快捷指令命名为「Penny 记账」</>,
                  ]}
                />
                <p className="mt-2.5 text-[12px] leading-relaxed text-muted">
                  iOS 不允许快捷指令直接打开主屏幕上的网页 App，所以这里把识别结果放进剪贴板：之后打开 Penny，点「一句话记账」里的 <b className="text-fg-2">粘贴</b>，就会自动识别。
                </p>
              </>
            )}
          </div>
          <div className="rounded-xl bg-surface-2/60 p-3.5">
            <div className="mb-2.5 text-[13px] font-semibold">第二步：绑定到轻点背面</div>
            <Steps items={[<>打开 iPhone <Act>设置</Act> › 辅助功能 › 触控 › 轻点背面</>, <>选择 <Act>轻点两下</Act>，再选刚才的「Penny 记账」</>]} />
          </div>
          <p className="text-[12px] leading-relaxed text-muted">截屏和文字识别都在你的 iPhone 上完成；识别出的文字和普通的一句话记账一样，只会发给你自己配置的 AI 服务商。</p>
        </div>
      )}

      {os === 'android' && (
        <div className="mt-4 space-y-4">
          <div className="rounded-xl bg-surface-2/60 p-3.5">
            <div className="mb-2.5 text-[13px] font-semibold">分享截图给 Penny</div>
            <Steps
              items={[
                <>先把 Penny 安装到桌面：用 Chrome 或 Edge 打开本站，菜单里选 <Act>安装应用</Act> / <Act>添加到主屏幕</Act></>,
                <>付款后截图，在相册或通知栏里点 <Act>分享</Act>，选择 <Act>Penny</Act></>,
                <>Penny 会打开并自动识别截图里的每一笔交易，确认后记下</>,
              ]}
            />
          </div>
          <div className="rounded-xl bg-surface-2/60 p-3.5 text-[13px] leading-relaxed text-fg-2">
            长按桌面上的 Penny 图标，还有 <b className="text-fg">记一笔</b> 和 <b className="text-fg">一句话记账</b> 两个快捷入口。
          </div>
        </div>
      )}

      {os === 'link' && (
        <div className="mt-4 space-y-3 text-[13px] leading-relaxed text-fg-2">
          <p>任何能打开网址的自动化工具（快捷指令、Tasker、Raycast、浏览器书签）都可以用下面的链接直接进入记账：</p>
          {[
            ['一句话记账，自动识别', 'https://penny.astrumstudio.top/add?text=午饭15 奶茶12'],
            ['打开记一笔并填好金额', 'https://penny.astrumstudio.top/add?amount=15&note=午饭'],
            ['记一笔收入', 'https://penny.astrumstudio.top/add?amount=2000&type=income&note=生活费'],
          ].map(([t, u]) => (
            <div key={u} className="rounded-xl bg-surface-2/60 p-3">
              <div className="mb-1.5 text-[12.5px] font-medium text-fg">{t}</div>
              <div className="flex items-center gap-2">
                <code className="min-w-0 flex-1 truncate rounded-lg bg-surface px-2 py-1 text-[12px]">{u}</code>
                <Button size="sm" variant="secondary" onClick={() => copy(u)}>
                  <Copy className="size-3.5" />
                </Button>
              </div>
            </div>
          ))}
          <p className="text-[12px] text-muted">链接里的中文和空格需要做 URL 编码（快捷指令里用「URL 编码」操作）。</p>
        </div>
      )}
    </Section>
  )
}
