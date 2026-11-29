// OpenAI-compatible chat completions adapter (DeepSeek / Qwen / GLM / Kimi / Gemini / OpenRouter / Ollama ...)
// Pure fetch + SSE so it runs entirely in the browser.
import { AIError, STEP_LIMIT_NOTE, type ResolvedConfig, type RunOptions } from './types'
import { estimateTokens } from './memory'

type OAMsg =
  | { role: 'system' | 'user' | 'assistant'; content: string | unknown[]; tool_calls?: unknown[] }
  | { role: 'tool'; tool_call_id: string; content: string }

function toContent(text: string, images?: string[]) {
  if (!images?.length) return text
  return [{ type: 'text', text }, ...images.map((url) => ({ type: 'image_url', image_url: { url } }))]
}

async function* sse(res: Response, signal?: AbortSignal) {
  const reader = res.body!.getReader()
  const dec = new TextDecoder()
  let buf = ''
  while (true) {
    if (signal?.aborted) {
      reader.cancel().catch(() => {})
      return
    }
    const { value, done } = await reader.read()
    if (done) break
    buf += dec.decode(value, { stream: true })
    let i: number
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim()
      buf = buf.slice(i + 1)
      if (!line.startsWith('data:')) continue
      const data = line.slice(5).trim()
      if (data === '[DONE]') return
      try {
        yield JSON.parse(data)
      } catch {
        /* ignore partial */
      }
    }
  }
}

export async function readError(res: Response) {
  let msg = `${res.status} ${res.statusText}`
  try {
    const j = await res.json()
    msg = j?.error?.message || j?.message || j?.msg || JSON.stringify(j).slice(0, 300)
  } catch {
    /* noop */
  }
  return new AIError(msg, res.status)
}

export async function runOpenAI(cfg: ResolvedConfig, o: RunOptions): Promise<string> {
  const hasImages = o.history.some((h) => h.images?.length)
  const model = hasImages && cfg.visionModel ? cfg.visionModel : cfg.model
  const msgs: OAMsg[] = [{ role: 'system', content: o.system }]
  for (const h of o.history) msgs.push({ role: h.role, content: h.role === 'user' ? toContent(h.text, h.images) : h.text })

  let tools = o.tools?.length
    ? o.tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.parameters } }))
    : undefined
  let finalText = ''
  const maxSteps = o.maxSteps ?? 8

  /** Replace older tool results with a stub when the running conversation outgrows the budget. */
  const trim = () => {
    if (!o.maxContextTokens) return
    const toolIdx = msgs.map((m, i) => (m.role === 'tool' ? i : -1)).filter((i) => i >= 0)
    for (const i of toolIdx.slice(0, -2)) {
      if (estimateTokens(JSON.stringify(msgs)) <= o.maxContextTokens) return
      const m = msgs[i] as { role: 'tool'; tool_call_id: string; content: string }
      if (m.content.length > 120) msgs[i] = { ...m, content: '{"note":"较早的工具结果已省略以节省上下文，如仍需要请重新查询"}' }
    }
  }

  for (let step = 0; step < maxSteps; step++) {
    trim()
    const body: Record<string, unknown> = { model, messages: msgs, stream: true, temperature: cfg.temperature }
    if (tools) body.tools = tools
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    if (cfg.apiKey) headers.Authorization = `Bearer ${cfg.apiKey}`
    if (cfg.providerId === 'openrouter') {
      headers['HTTP-Referer'] = location.origin
      headers['X-Title'] = 'Penny'
    }
    let res: Response
    try {
      res = await fetch(cfg.baseURL.replace(/\/+$/, '') + '/chat/completions', {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal: o.signal,
      })
    } catch (e) {
      if ((e as Error).name === 'AbortError') throw e
      throw new AIError('网络请求失败：可能是该服务不允许浏览器直接访问（CORS），或网络不通。可尝试其它服务商或中转地址。')
    }
    if (!res.ok) {
      const err = await readError(res)
      // Some models don't support tools — retry once without.
      if (tools && res.status === 400 && /tool|function/i.test(err.message)) {
        tools = undefined
        step--
        continue
      }
      throw err
    }

    let text = ''
    const calls: { id: string; name: string; args: string }[] = []
    for await (const chunk of sse(res, o.signal)) {
      const delta = chunk.choices?.[0]?.delta
      if (!delta) continue
      const r = delta.reasoning_content ?? delta.reasoning
      if (r) o.onEvent?.({ type: 'reasoning', delta: r })
      if (delta.content) {
        text += delta.content
        o.onEvent?.({ type: 'text', delta: delta.content })
      }
      for (const tc of delta.tool_calls ?? []) {
        const idx = tc.index ?? calls.length
        const cur = (calls[idx] ??= { id: '', name: '', args: '' })
        if (tc.id) cur.id = tc.id
        if (tc.function?.name) cur.name += tc.function.name
        if (tc.function?.arguments) cur.args += tc.function.arguments
      }
    }
    finalText += text
    const valid = calls.filter((c) => c && c.name)
    if (!valid.length || !o.execTool) return finalText

    valid.forEach((c, i) => (c.id ||= `call_${step}_${i}`))
    msgs.push({
      role: 'assistant',
      content: text,
      tool_calls: valid.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: c.args || '{}' } })),
    })
    for (const c of valid) {
      o.onEvent?.({ type: 'tool_start', id: c.id, name: c.name, args: c.args })
      let out: string
      let isErr = false
      try {
        const args = c.args ? JSON.parse(c.args) : {}
        const r = await o.execTool(c.id, c.name, args)
        out = JSON.stringify(r.output)
        isErr = !!r.error
      } catch (e) {
        out = JSON.stringify({ error: (e as Error).message })
        isErr = true
      }
      o.onEvent?.({ type: 'tool_end', id: c.id, result: out, error: isErr })
      msgs.push({ role: 'tool', tool_call_id: c.id, content: out })
    }
    if (text) {
      finalText += '\n\n'
      o.onEvent?.({ type: 'text', delta: '\n\n' })
    }
  }
  if (o.execTool) {
    finalText += STEP_LIMIT_NOTE
    o.onEvent?.({ type: 'text', delta: STEP_LIMIT_NOTE })
  }
  return finalText
}

export async function listOpenAIModels(cfg: ResolvedConfig): Promise<string[]> {
  const res = await fetch(cfg.baseURL.replace(/\/+$/, '') + '/models', {
    headers: cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {},
  })
  if (!res.ok) throw await readError(res)
  const j = await res.json()
  return (j.data ?? j.models ?? []).map((m: { id?: string; name?: string }) => m.id ?? m.name).filter(Boolean).sort()
}
