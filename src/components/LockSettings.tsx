import { useEffect, useState } from 'react'
import { Lock } from 'lucide-react'
import { Section, Row } from './SettingsParts'
import { Button, Segmented, Select, Switch } from './ui'
import { Sheet, toast } from './ui/overlay'
import { PinPad } from './AppLock'
import { useSettings } from '../store/settings'
import { useUI } from '../store/ui'
import { bioAvailable, disableLock, enrollBio, setPin, verifyPin } from '../lib/applock'

type Flow = null | { kind: 'set' | 'change' | 'off'; step: 'verify' | 'new' | 'confirm'; first?: string; len: number }

export function LockSection() {
  const s = useSettings()
  const setLocked = useUI((u) => u.setLocked)
  const [flow, setFlow] = useState<Flow>(null)
  const [err, setErr] = useState(0)
  const [bio, setBio] = useState(false)
  useEffect(() => {
    bioAvailable().then(setBio)
  }, [])
  const on = !!s.lockHash

  async function step(pin: string) {
    if (!flow) return
    if (flow.step === 'verify') {
      if (!(await verifyPin(pin))) return setErr((e) => e + 1)
      setErr(0)
      if (flow.kind === 'off') {
        disableLock()
        setFlow(null)
        return toast.success('已关闭 App 锁')
      }
      return setFlow({ ...flow, step: 'new' })
    }
    if (flow.step === 'new') return setFlow({ ...flow, step: 'confirm', first: pin })
    if (pin !== flow.first) {
      setErr((e) => e + 1)
      return setFlow({ ...flow, step: 'new', first: undefined })
    }
    await setPin(pin)
    setErr(0)
    setFlow(null)
    toast.success(flow.kind === 'set' ? 'App 锁已开启' : '密码已修改')
  }

  const title = !flow ? '' : flow.step === 'verify' ? '输入当前密码' : flow.step === 'new' ? (flow.kind === 'set' ? '设置解锁密码' : '输入新密码') : '再输入一次'

  return (
    <Section id="lock" icon={Lock} title="App 锁" desc="打开 Penny 或从后台回来时需要输入密码，防止别人拿起你的手机就看到账本。它是隐私屏，不会加密本机数据。">
      {!on ? (
        <Button variant="primary" size="sm" onClick={() => setFlow({ kind: 'set', step: 'new', len: 4 })}>
          设置密码
        </Button>
      ) : (
        <>
          <Row label="面容 / 指纹解锁" desc={bio ? '用设备的面容 ID、触控 ID 或指纹解锁' : '这台设备或浏览器不支持'}>
            <Switch
              checked={!!s.lockBioId}
              onChange={async (v) => {
                if (!v) return s.set({ lockBioId: '' })
                try {
                  await enrollBio()
                  toast.success('已开启面容 / 指纹解锁')
                } catch {
                  toast.error('没有完成验证，未开启')
                }
              }}
              label="面容 / 指纹解锁"
            />
          </Row>
          <Row label="自动上锁" desc="离开 Penny 多久后需要重新解锁">
            <Select
              value={String(s.lockAfterMin)}
              onChange={(v) => s.set({ lockAfterMin: Number(v) })}
              options={[
                { value: '0', label: '立即' },
                { value: '1', label: '1 分钟后' },
                { value: '5', label: '5 分钟后' },
                { value: '15', label: '15 分钟后' },
              ]}
              className="w-32"
            />
          </Row>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" onClick={() => setLocked(true)}>
              立即上锁
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setFlow({ kind: 'change', step: 'verify', len: s.lockLen })}>
              修改密码
            </Button>
            <Button size="sm" variant="ghost" className="text-expense" onClick={() => setFlow({ kind: 'off', step: 'verify', len: s.lockLen })}>
              关闭 App 锁
            </Button>
          </div>
        </>
      )}

      <Sheet open={!!flow} onClose={() => setFlow(null)} title={title}>
        {flow && (
          <div className="flex flex-col items-center pb-2">
            {flow.step === 'new' && (
              <Segmented
                layoutId="pin-len"
                value={String(flow.len) as '4' | '6'}
                onChange={(v) => setFlow({ ...flow, len: Number(v) })}
                options={[
                  { value: '4', label: '4 位数字' },
                  { value: '6', label: '6 位数字' },
                ]}
              />
            )}
            <p className="mt-3 h-5 text-[13px] text-muted">{err ? (flow.step === 'verify' ? '密码不对' : '两次输入不一样，请重新设置') : flow.step === 'confirm' ? '确认一下刚才的密码' : ''}</p>
            <div className="mt-2">
              <PinPad key={`${flow.step}-${flow.len}`} len={flow.step === 'verify' ? s.lockLen : flow.len} error={!!err} onDone={step} />
            </div>
            {flow.kind === 'set' && flow.step === 'new' && <p className="mt-5 text-center text-[12px] leading-relaxed text-muted">忘记密码只能清除这台设备的数据后重新开始（开了同步可以用同步密钥恢复），请记牢。</p>}
          </div>
        )}
      </Sheet>
    </Section>
  )
}
