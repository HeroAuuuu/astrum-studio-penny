/**
 * 隐私与安全 — what is stored where, how sync is encrypted, what the server keeps, and the honest limits.
 * Keep every statement here in line with the code (sync.ts, functions/api/*, server/*, public/_headers).
 */
import clsx from 'clsx'
import { Check, Cloud, ExternalLink, Eye, HardDrive, Lock, Server, ShieldCheck, TriangleAlert, Waypoints, X } from 'lucide-react'
import { Page, PageHeader } from '../components/Layout'
import { Card } from '../components/ui'

const REPO = 'https://github.com/HeroAuuuu/astrum-studio-penny'
const UPDATED = '2026年11月30日'

function Block({ icon: Icon, title, children, id }: { icon: typeof Lock; title: string; children: React.ReactNode; id?: string }) {
  return (
    <Card id={id} className="scroll-mt-24 p-5 md:p-6">
      <h2 className="flex items-center gap-2 text-[16px] font-semibold">
        <Icon className="size-[18px] text-fg-2" />
        {title}
      </h2>
      <div className="mt-3 space-y-3 text-[13.5px] leading-relaxed text-fg-2">{children}</div>
    </Card>
  )
}

function List({ items, tone }: { items: React.ReactNode[]; tone?: 'yes' | 'no' }) {
  return (
    <ul className="space-y-1.5">
      {items.map((it, i) => (
        <li key={i} className="flex gap-2">
          {tone === 'yes' ? (
            <Check className="mt-[3px] size-4 shrink-0 text-income" />
          ) : tone === 'no' ? (
            <X className="mt-[3px] size-4 shrink-0 text-muted" />
          ) : (
            <span className="mt-[9px] size-1 shrink-0 rounded-full bg-muted" />
          )}
          <span className="min-w-0">{it}</span>
        </li>
      ))}
    </ul>
  )
}

function Table({ rows, head }: { rows: React.ReactNode[][]; head: string[] }) {
  return (
    <>
      {/* phones: one small card per row */}
      <div className="space-y-2 sm:hidden">
        {rows.map((r, i) => (
          <div key={i} className="rounded-xl bg-surface-2/70 px-3.5 py-2.5 text-[13px]">
            <div className="font-medium text-fg">{r[0]}</div>
            {r.slice(1).map((c, j) => (
              <div key={j} className="mt-1">
                <span className="text-[11.5px] text-muted">{head[j + 1]}：</span>
                {c}
              </div>
            ))}
          </div>
        ))}
      </div>
    <div className="-mx-1 hidden sm:block">
      <table className="w-full border-collapse text-left text-[13px]">
        <thead>
          <tr className="text-[12px] text-muted">
            {head.map((h) => (
              <th key={h} className="px-1 pb-2 font-normal">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-t border-line align-top">
              {r.map((c, j) => (
                <td key={j} className={clsx('px-1 py-2', j === 0 && 'whitespace-nowrap font-medium text-fg')}>
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    </>
  )
}

export default function Security() {
  return (
    <Page>
      <PageHeader back="/me" title="隐私与安全" sub={`更新于 ${UPDATED}`} />
      <div className="mx-auto max-w-3xl space-y-4">
        <div className="rounded-2xl bg-hero p-5 text-hero-fg md:p-6 dark:ring-1 dark:ring-line">
          <div className="flex items-center gap-2 text-[13px] text-white/70">
            <ShieldCheck className="size-4" /> 一句话版本
          </div>
          <p className="mt-2 text-[17px] font-semibold leading-relaxed">
            账本默认只保存在你的设备上。开启同步后，数据在你的设备上加密后才上传，我们的服务器只拿到一串解不开的密文，看不到任何一笔账。
          </p>
          <p className="mt-2 text-[13px] text-white/70">不需要注册，没有手机号、邮箱或实名信息。</p>
        </div>

        <Block icon={HardDrive} title="数据存在哪里">
          <Table
            head={['内容', '保存位置', '会不会离开设备']}
            rows={[
              ['账目、分类、账户、预算、心愿、借还款', '本机浏览器（IndexedDB）', '只在开启同步时，加密后上传'],
              ['AI 对话', '本机', '不同步；提问时相关内容会发给你选的 AI 服务商'],
              ['AI 长期记忆、AI 报告', '本机', '开启同步时，和账本一起加密后上传'],
              ['设置（昵称、账期起始日、默认账户、主题色、AI 服务商与模型等）', '本机浏览器存储', '「同步设置」开启时（默认开启）加密后同步'],
              ['AI 的 API Key', '本机浏览器存储', '发给对应的 AI 服务商；只有你打开「同步 API Key」时，才会加密后同步到你的其他设备'],
              ['坚果云 / GitHub 账号信息', '本机', '只用于连接你自己的存储'],
              ['同步密钥', '本机', '从不上传'],
              ['会员卡密与登录凭证', '本机', '激活和刷新会员时发给本站'],
            ]}
          />
        </Block>

        <Block icon={Lock} title="同步：端到端加密" id="sync">
          <p>和 1Password、iCloud「高级数据保护」同一思路：加密和解密只在你的设备上进行，存储方（无论是我们的服务器、坚果云还是 GitHub）只保存密文。</p>
          <List
            items={[
              <>开启同步时在设备上随机生成 <b className="text-fg">同步密钥</b>（160 位随机数，无法被猜出），它只保存在你的设备上，不会上传。</>,
              <>上传前，账本先压缩，再用 <b className="text-fg">AES-256-GCM</b> 加密；加密密钥由同步密钥经 PBKDF2-SHA256（21 万次迭代）生成，每次上传都使用新的随机数。</>,
              <>GCM 自带防篡改校验：云端的数据被改动一个字节，设备都会拒绝解密。</>,
              <>服务器用来存放数据的编号是同步密钥的哈希值，无法从编号反推出密钥。</>,
              <>多台设备的改动在设备上解密后合并，再加密上传，服务器全程不需要看懂内容。</>,
              <>设置默认一起同步；API Key 只有你在「多设备同步」里打开开关才会同步，同样是加密后的密文；AI 对话不同步。深浅色、记账提醒、隐藏金额等每台设备单独设置。</>,
            ]}
          />
          <div className="rounded-xl bg-surface-2/70 px-3.5 py-2.5 text-[12.5px]">
            正因为我们没有钥匙，同步密钥一旦丢失，云端数据就无法恢复（本机数据不受影响）。请把它保存在密码管理器等安全的地方。
          </div>
        </Block>

        <Block icon={Server} title="官方云同步（会员）的服务端措施" id="cloud">
          <List
            items={[
              <>服务运行在 Cloudflare，全程 HTTPS（并开启 HSTS，浏览器只会用加密连接访问本站）。</>,
              <>每个同步空间只保存：密文、大小、版本号、更新时间、当天上传次数、所属会员卡编号、自动删除日期。</>,
              <>写入带版本号校验，两台设备同时上传不会互相覆盖，而是自动合并。</>,
              <>防滥用：每个网络每分钟请求数上限、同一空间两次写入至少间隔 5 秒、每天上传次数与容量上限（会员 8MB）、同一网络每天新建空间数上限。</>,
              <>你可以随时在「设置 › 多设备同步」里删除云端数据，立即生效。</>,
              <>会员到期后，云端副本只读保留 30 天（期间可以下载），之后由存储系统自动删除，不需要人工处理。</>,
            ]}
          />
          <h3 className="pt-1 text-[14px] font-semibold text-fg">会员卡密与登录</h3>
          <List
            items={[
              <>卡密为 100 位随机字符串，服务器只保存它加盐后的哈希值，不保存卡密明文。</>,
              <>激活后设备拿到的是服务器签名的登录凭证，7 天有效、自动续期，无法伪造或篡改。</>,
              <>设备标识在本机随机生成，服务器只保存它的哈希；每张卡密默认最多绑定 3 台设备，可以自助解绑。</>,
              <>同一网络 10 分钟内最多尝试 20 次卡密或订单号，防止暴力猜测。</>,
            ]}
          />
          <h3 className="pt-1 text-[14px] font-semibold text-fg">付款</h3>
          <List
            items={[
              <>付款在爱发电完成，本站接触不到你的银行卡、微信或支付宝信息。</>,
              <>本站只记录订单号、金额和购买的规格；收到付款通知后，会向爱发电官方接口核实订单确实已支付，才会发放会员，伪造的通知不起作用。</>,
              <>每笔订单只对应一张卡密，重复兑换得到的是同一张。</>,
            ]}
          />
          <h3 className="pt-1 text-[14px] font-semibold text-fg">管理后台</h3>
          <List
            items={[
              <>使用独立的管理密钥，连续输错会被锁定 10 分钟。</>,
              <>后台能看到的也只有上面列出的元数据（会员卡状态、设备名称如「iPhone · Safari」、订单信息），看不到任何账本内容。</>,
            ]}
          />
        </Block>

        <Block icon={Eye} title="我们能看到什么">
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <div className="mb-2 text-[13px] font-semibold text-fg">能看到</div>
              <List
                tone="yes"
                items={['同步空间的大小、更新时间、当天上传次数', '会员卡的状态、到期时间、绑定的设备名称和最后在线时间', '爱发电订单号、金额、购买的规格', '为限流临时使用的网络地址（不写入数据库）']}
              />
            </div>
            <div>
              <div className="mb-2 text-[13px] font-semibold text-fg">看不到</div>
              <List tone="no" items={['任何一笔账的金额、分类、备注、时间', '账户余额、预算、心愿、借还款', '你的同步密钥、AI 对话、API Key', '你的姓名、手机号、邮箱（我们从不收集）']} />
            </div>
          </div>
        </Block>

        <Block icon={HardDrive} title="本地安全措施">
          <List
            items={[
              <>页面不加载任何第三方脚本、统计或广告代码（内容安全策略只允许本站脚本）。</>,
              <>禁止本站被嵌入其他网站（防止点击劫持），跳转时不发送来源信息，禁用摄像头、定位等权限；麦克风只允许本站在你点「说话」时使用。</>,
              <>语音记账使用浏览器自带的语音识别：iPhone 上由苹果处理，安卓 / 电脑 Chrome 上由谷歌处理，识别出的文字和手动输入一样处理。</>,
              <>「App 锁」：打开 Penny 或离开一段时间后回来需要输入密码，支持面容 / 指纹。密码只以加盐哈希保存在本机；它是隐私屏，不会加密本机数据。</>,
              <>「隐藏金额」模式：在公共场合打开时，金额都显示为 ¥****。</>,
              <>备份提醒与一键导出；换设备或清理浏览器前可以完整导出、再导入。</>,
              <>「设置 › 数据」里可以一键清除这台设备上的全部数据。</>,
            ]}
          />
        </Block>

        <Block icon={Waypoints} title="与第三方服务的数据往来">
          <Table
            head={['服务', '发送什么', '是否经过本站']}
            rows={[
              ['AI 服务商（你自己选的）', '你的提问、相关的账目摘要、你上传的截图', '不经过：浏览器直连，用你自己的 Key，受该服务商的隐私政策约束'],
              ['坚果云', '加密后的同步文件，以及你填的账号和应用密码', '经过：坚果云不允许网页直连，本站只转发到 dav.jianguoyun.com，不保存任何内容'],
              ['GitHub Gist', '加密后的同步文件', '不经过：浏览器直连 GitHub'],
              ['汇率查询', '币种和日期（不含金额）', '经过：本站代为查询并缓存，你的网络地址不会发给汇率服务'],
              ['爱发电', '付款信息', '在爱发电页面完成，本站只向其核实订单'],
            ]}
          />
        </Block>

        <Block icon={TriangleAlert} title="已知限制（如实说明）">
          <List
            items={[
              <><b className="text-fg">本机数据没有额外加密。</b>能解锁你设备、打开这个浏览器的人能看到账本。建议开启「App 锁」并给设备设置锁屏；App 锁只是挡住界面，懂技术的人仍可能从浏览器存储里读到数据。公用电脑用完后清除数据。</>,
              <><b className="text-fg">API Key 以明文保存在浏览器里。</b>建议为 Penny 单独创建一个 Key，并在服务商后台设置用量上限。</>,
              <><b className="text-fg">导出的备份文件是明文。</b>请像保管银行流水一样保管它，不要发到群里或公开网盘。</>,
              <><b className="text-fg">加密由网页代码完成。</b>你信任的是本站发布的代码。源代码公开在 GitHub，任何人都可以检查加密是否如上所述。</>,
              <><b className="text-fg">元数据不加密。</b>服务器知道某个同步空间有多大、什么时候更新过，但不知道内容。</>,
              <><b className="text-fg">暂不支持一键更换同步密钥。</b>如果怀疑密钥泄露，请先「删除云端数据」，再用新密钥重新开启同步。</>,
            ]}
          />
        </Block>

        <Block icon={Cloud} title="你可以做的">
          <List
            items={[
              '把同步密钥存进密码管理器，不要截图发给别人',
              '给手机和电脑设置锁屏密码',
              '定期导出备份，换手机前一定导出',
              '为 Penny 单独申请 AI Key 并设置额度',
              '在公用电脑上使用后，到「设置 › 数据」清除全部数据',
            ]}
          />
        </Block>

        <Card className="flex flex-col gap-3 p-5 text-[13px] text-fg-2 sm:flex-row sm:items-center sm:justify-between">
          <span>发现安全问题，或对以上说明有疑问，欢迎在 GitHub 反馈。</span>
          <a href={REPO} target="_blank" rel="noreferrer" className="inline-flex shrink-0 items-center gap-1 font-medium text-accent">
            查看源代码 <ExternalLink className="size-3.5" />
          </a>
        </Card>
        <p className="pb-6 text-center text-[12px] text-muted">Astrum Studio · {UPDATED}</p>
      </div>
    </Page>
  )
}
