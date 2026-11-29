/** Draws a portrait share card (1080×1440) on a canvas — no DOM screenshot, CSP-safe, crisp. */

export interface CardData {
  eyebrow: string // e.g. "2026 年度账单"
  headline: string // e.g. "这一年，你一共花了"
  total: string // e.g. "¥7,758"
  stats: { label: string; value: string }[] // up to 3
  categories: { name: string; amount: string; share: number; color: string }[] // up to 5
  facts: { label: string; value: string }[] // up to 4
}

const W = 1080
const INK = '#2a2826'
const PAPER = '#faf9f7'
const MUTED = '#8a857f'
const LINE = '#e8e5e0'
const FONT = `"Inter Variable", "PingFang SC", "HarmonyOS Sans SC", "MiSans", "Microsoft YaHei", system-ui, sans-serif`

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, r)
}

function fitText(ctx: CanvasRenderingContext2D, text: string, max: number) {
  if (ctx.measureText(text).width <= max) return text
  let t = text
  while (t.length > 1 && ctx.measureText(t + '…').width > max) t = t.slice(0, -1)
  return t + '…'
}

export async function drawShareCard(d: CardData): Promise<Blob> {
  await document.fonts?.ready
  const pad = 64
  const cats = d.categories.slice(0, 5)
  const facts = d.facts.slice(0, 4)
  // Lay out vertically first so the canvas is exactly as tall as its content.
  const catsEnd = pad + 470 + 88 + 40 + (cats.length ? cats.length * 84 : 60)
  const factsEnd = facts.length ? catsEnd + 64 + Math.ceil(facts.length / 2) * 150 - 22 : catsEnd
  const H = Math.max(1350, factsEnd + 72 + 52 + pad)
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const ctx = c.getContext('2d')!
  ctx.textBaseline = 'alphabetic'

  ctx.fillStyle = PAPER
  ctx.fillRect(0, 0, W, H)

  // Ink header block
  roundRect(ctx, pad, pad, W - pad * 2, 470, 36)
  ctx.fillStyle = INK
  ctx.fill()

  ctx.fillStyle = 'rgba(250,249,247,0.55)'
  ctx.font = `500 30px ${FONT}`
  ctx.fillText(d.eyebrow, pad + 56, pad + 92)
  ctx.fillStyle = 'rgba(250,249,247,0.8)'
  ctx.font = `400 34px ${FONT}`
  ctx.fillText(d.headline, pad + 56, pad + 160)
  ctx.fillStyle = PAPER
  ctx.font = `700 120px ${FONT}`
  ctx.fillText(fitText(ctx, d.total, W - pad * 2 - 112), pad + 52, pad + 290)

  const colW = (W - pad * 2 - 112) / Math.max(d.stats.length, 1)
  d.stats.slice(0, 3).forEach((s, i) => {
    const x = pad + 56 + i * colW
    ctx.fillStyle = 'rgba(250,249,247,0.5)'
    ctx.font = `400 26px ${FONT}`
    ctx.fillText(s.label, x, pad + 372)
    ctx.fillStyle = PAPER
    ctx.font = `600 36px ${FONT}`
    ctx.fillText(fitText(ctx, s.value, colW - 16), x, pad + 420)
  })

  // Categories
  let y = pad + 470 + 88
  ctx.fillStyle = INK
  ctx.font = `600 34px ${FONT}`
  ctx.fillText('钱都花在了哪', pad + 8, y)
  y += 40
  for (const cat of cats) {
    y += 60
    ctx.fillStyle = cat.color
    ctx.beginPath()
    ctx.arc(pad + 20, y - 11, 10, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = INK
    ctx.font = `500 30px ${FONT}`
    ctx.fillText(fitText(ctx, cat.name, 360), pad + 48, y)
    ctx.font = `600 30px ${FONT}`
    ctx.textAlign = 'right'
    ctx.fillText(cat.amount, W - pad - 8, y)
    ctx.fillStyle = MUTED
    ctx.font = `400 26px ${FONT}`
    ctx.fillText(`${Math.round(cat.share * 100)}%`, W - pad - 200, y)
    ctx.textAlign = 'left'
    // bar
    const bx = pad + 48
    const bw = W - pad * 2 - 56
    roundRect(ctx, bx, y + 16, bw, 8, 4)
    ctx.fillStyle = LINE
    ctx.fill()
    roundRect(ctx, bx, y + 16, Math.max(bw * cat.share, 8), 8, 4)
    ctx.fillStyle = cat.color
    ctx.fill()
    y += 24
  }
  if (!cats.length) {
    y += 60
    ctx.fillStyle = MUTED
    ctx.font = `400 28px ${FONT}`
    ctx.fillText('暂无支出', pad + 8, y)
  }

  // Facts grid (2 × 2)
  if (facts.length) {
    y += 64
    const gw = (W - pad * 2 - 24) / 2
    facts.forEach((f, i) => {
      const x = pad + (i % 2) * (gw + 24)
      const fy = y + Math.floor(i / 2) * 150
      roundRect(ctx, x, fy, gw, 128, 24)
      ctx.fillStyle = '#ffffff'
      ctx.fill()
      ctx.strokeStyle = LINE
      ctx.lineWidth = 2
      ctx.stroke()
      ctx.fillStyle = MUTED
      ctx.font = `400 26px ${FONT}`
      ctx.fillText(fitText(ctx, f.label, gw - 56), x + 28, fy + 48)
      ctx.fillStyle = INK
      ctx.font = `700 40px ${FONT}`
      ctx.fillText(fitText(ctx, f.value, gw - 56), x + 28, fy + 100)
    })
  }

  // Footer
  ctx.fillStyle = INK
  roundRect(ctx, pad, H - pad - 52, 52, 52, 12)
  ctx.fill()
  ctx.fillStyle = PAPER
  ctx.font = `700 32px ${FONT}`
  ctx.textAlign = 'center'
  ctx.fillText('P', pad + 26, H - pad - 15)
  ctx.textAlign = 'left'
  ctx.fillStyle = INK
  ctx.font = `600 28px ${FONT}`
  ctx.fillText('Penny 记账', pad + 72, H - pad - 28)
  ctx.fillStyle = MUTED
  ctx.font = `400 24px ${FONT}`
  ctx.textAlign = 'right'
  ctx.fillText('penny.astrumstudio.top', W - pad, H - pad - 28)
  ctx.textAlign = 'left'

  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('生成图片失败'))), 'image/png'))
}

/** Share via the system sheet when possible (mobile), otherwise download. */
export async function shareOrDownload(blob: Blob, filename: string) {
  const file = new File([blob], filename, { type: 'image/png' })
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: 'Penny 记账' })
      return 'shared'
    } catch (e) {
      if ((e as Error).name === 'AbortError') return 'cancelled'
    }
  }
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  return 'downloaded'
}
