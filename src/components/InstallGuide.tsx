import { Download, Share, SquarePlus, Ellipsis, ExternalLink } from 'lucide-react'
import { Button } from './ui'
import { isIOS, isStandalone, isWeChat, promptInstall, useInstall } from '../lib/install'
import { toast } from './ui/overlay'

/** Explains how to put Penny on the home screen for the current browser. Renders nothing once installed. */
export function InstallGuide({ compact }: { compact?: boolean }) {
  const { canPrompt, installed } = useInstall()
  if (isStandalone() || installed) return null

  if (isWeChat())
    return (
      <Box compact={compact} title="在浏览器中打开">
        微信内无法添加到主屏幕。点右上角 <Ellipsis className="inline size-4 align-[-3px]" />，选择「在浏览器打开」，再按提示添加。
      </Box>
    )

  if (canPrompt)
    return (
      <Box compact={compact} title="安装 Penny 到桌面" action={<Button size="sm" variant="primary" onClick={() => promptInstall().then((ok) => ok && toast.success('已安装'))}><Download className="size-4" /> 安装</Button>}>
        像 App 一样从桌面打开，全屏使用，离线也能记账。
      </Box>
    )

  if (isIOS())
    return (
      <Box compact={compact} title="添加到主屏幕">
        <ol className="mt-1 space-y-1.5">
          <Step n={1}>
            点 Safari 底部的 <Ellipsis className="inline size-4 align-[-3px]" />（或地址栏旁的分享按钮 <Share className="inline size-4 align-[-3px]" />）
          </Step>
          <Step n={2}>选择「共享」，在弹出的面板中向下滑动</Step>
          <Step n={3}>
            点「添加到主屏幕」<SquarePlus className="ml-1 inline size-4 align-[-3px]" />，保持「作为网页 App 打开」开启，点「添加」
          </Step>
        </ol>
        <p className="mt-2 text-[11.5px] text-muted">添加后从主屏幕打开：全屏显示、可离线使用，也能开启记账提醒通知。</p>
      </Box>
    )

  return (
    <Box compact={compact} title="安装到桌面">
      在浏览器菜单中选择「安装应用」或「添加到主屏幕」<ExternalLink className="ml-1 inline size-3.5 align-[-2px]" />，即可像 App 一样使用。
    </Box>
  )
}

function Box({ title, children, action, compact }: { title: string; children: React.ReactNode; action?: React.ReactNode; compact?: boolean }) {
  return (
    <div className={compact ? 'rounded-xl border border-line bg-surface p-3.5' : 'card p-4'}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="text-[14px] font-semibold">{title}</div>
          <div className="mt-1 text-[12.5px] leading-relaxed text-fg-2">{children}</div>
        </div>
        {action}
      </div>
    </div>
  )
}

function Step({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <li className="flex gap-2">
      <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-fg text-[11px] font-semibold text-bg">{n}</span>
      <span className="min-w-0 flex-1">{children}</span>
    </li>
  )
}
