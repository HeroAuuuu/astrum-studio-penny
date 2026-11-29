import { useEffect, useState } from 'react'
import { Share2, Download } from 'lucide-react'
import { Button } from './ui'
import { Sheet, toast } from './ui/overlay'
import { drawShareCard, shareOrDownload, type CardData } from '../lib/shareCard'

export function ShareCardButton({ getData, filename, label = '分享', className }: { getData: () => CardData | null; filename: string; label?: string; className?: string }) {
  const [blob, setBlob] = useState<Blob | null>(null)
  const [url, setUrl] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => () => void (url && URL.revokeObjectURL(url)), [url])

  async function open() {
    const d = getData()
    if (!d) return toast.error('暂无数据可分享')
    setBusy(true)
    try {
      const b = await drawShareCard(d)
      setBlob(b)
      setUrl(URL.createObjectURL(b))
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Button variant="secondary" size="sm" loading={busy} onClick={open} className={className} aria-label="分享图片" title="生成分享图片">
        {!busy && <Share2 className="size-4" />} {label}
      </Button>
      <Sheet open={!!blob} onClose={() => setBlob(null)} title="分享图片">
        {url && <img src={url} alt="分享图片预览" className="mx-auto w-full max-w-[360px] rounded-xl border border-line" />}
        <Button
          variant="primary"
          size="lg"
          className="mt-4 w-full"
          onClick={async () => {
            if (!blob) return
            const r = await shareOrDownload(blob, filename)
            if (r === 'downloaded') toast.success('图片已保存')
            if (r !== 'cancelled') setBlob(null)
          }}
        >
          <Download className="size-4" /> 保存 / 分享
        </Button>
        <p className="mt-2 text-center text-[12px] text-muted">手机上可直接发送到微信或保存到相册</p>
      </Sheet>
    </>
  )
}
