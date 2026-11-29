// Claude adapter — official Anthropic SDK, running in the browser with the user's own key.
import Anthropic from '@anthropic-ai/sdk'
import { AIError, STEP_LIMIT_NOTE, type ResolvedConfig, type RunOptions } from './types'

type Msg = Anthropic.Beta.BetaMessageParam
type Block = Anthropic.Beta.BetaContentBlockParam

/** Models that use adaptive thinking + effort (Claude 4.6 and newer). */
function isModern(model: string) {
  return /claude-(opus|sonnet|haiku|fable|mythos)-(4-[6-9]|5)/.test(model)
}
/** Models that accept server-side refusal fallbacks. */
const FALLBACK_MODELS = /^claude-(fable-5-[12]|opus-5-5|opus-5|sonnet-5-5)$/

function client(cfg: ResolvedConfig) {
  return new Anthropic({
    apiKey: cfg.apiKey,
    baseURL: cfg.baseURL || undefined,
    dangerouslyAllowBrowser: true, // key lives only in this browser; requests go straight to the API
    maxRetries: 1,
  })
}

function imageBlock(dataUrl: string): Block {
  const m = dataUrl.match(/^data:(image\/[a-z+]+);base64,(.*)$/)
  if (!m) throw new AIError('图片格式不支持')
  return {
    type: 'image',
    source: { type: 'base64', media_type: m[1] as 'image/png', data: m[2] },
  }
}

function wrapError(e: unknown): Error {
  if ((e as Error)?.name === 'AbortError' || e instanceof Anthropic.APIUserAbortError) return e as Error
  if (e instanceof Anthropic.AuthenticationError) return new AIError('API Key 无效或已过期', 401)
  if (e instanceof Anthropic.PermissionDeniedError) return new AIError('没有权限访问该模型', 403)
  if (e instanceof Anthropic.NotFoundError) return new AIError('模型不存在，请检查模型名称', 404)
  if (e instanceof Anthropic.RateLimitError) return new AIError('请求太频繁或额度不足，稍后再试', 429)
  if (e instanceof Anthropic.APIConnectionError) return new AIError('连接 Anthropic 失败，请检查网络或 Base URL')
  if (e instanceof Anthropic.APIError) return new AIError(e.message, e.status)
  return e as Error
}

export async function runAnthropic(cfg: ResolvedConfig, o: RunOptions): Promise<string> {
  const c = client(cfg)
  const messages: Msg[] = o.history.map((h) =>
    h.role === 'user' && h.images?.length
      ? { role: 'user', content: [...h.images.map(imageBlock), { type: 'text', text: h.text || '请识别图片' }] }
      : { role: h.role, content: h.text || '…' },
  )
  const tools: Anthropic.Beta.BetaToolUnion[] | undefined = o.tools?.map((t) => ({
    name: t.name,
    description: t.description,
    input_schema: t.parameters as Anthropic.Beta.BetaTool.InputSchema,
    eager_input_streaming: true,
  }))
  const modern = isModern(cfg.model)
  const useFallback = FALLBACK_MODELS.test(cfg.model)
  let finalText = ''
  const maxSteps = o.maxSteps ?? 8

  try {
    for (let step = 0; step < maxSteps; step++) {
      const stream = c.beta.messages.stream(
        {
          model: cfg.model,
          max_tokens: 32000,
          system: o.system,
          messages,
          ...(tools?.length ? { tools } : {}),
          ...(modern
            ? {
                thinking: { type: 'adaptive', display: 'summarized' },
                output_config: { effort: o.json ? 'low' : 'medium' },
              }
            : {}),
          ...(useFallback ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' } : {}),
        },
        { signal: o.signal },
      )
      stream.on('text', (d) => {
        finalText += d
        o.onEvent?.({ type: 'text', delta: d })
      })
      stream.on('thinking', (d) => o.onEvent?.({ type: 'reasoning', delta: d }))
      const msg = await stream.finalMessage()

      if (msg.stop_reason === 'refusal') {
        const note = '\n\n> 模型拒绝了这个请求。换个说法试试？'
        finalText += note
        o.onEvent?.({ type: 'text', delta: note })
        return finalText
      }
      const uses = msg.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === 'tool_use')
      if (msg.stop_reason !== 'tool_use' || !uses.length || !o.execTool) return finalText

      // Replay the assistant turn unchanged (keeps thinking blocks valid).
      messages.push({ role: 'assistant', content: msg.content as Block[] })
      const results: Block[] = []
      for (const u of uses) {
        const args = JSON.stringify(u.input ?? {})
        o.onEvent?.({ type: 'tool_start', id: u.id, name: u.name, args })
        let out: string
        let isErr = false
        // eager_input_streaming means the API does not validate input — check shape ourselves.
        if (!u.input || typeof u.input !== 'object' || Array.isArray(u.input)) {
          out = JSON.stringify({ error: 'INVALID_JSON: tool input must be a JSON object, please retry' })
          isErr = true
        } else {
          try {
            const r = await o.execTool(u.id, u.name, u.input)
            out = JSON.stringify(r.output)
            isErr = !!r.error
          } catch (e) {
            out = JSON.stringify({ error: (e as Error).message })
            isErr = true
          }
        }
        o.onEvent?.({ type: 'tool_end', id: u.id, result: out, error: isErr })
        results.push({ type: 'tool_result', tool_use_id: u.id, content: out, is_error: isErr })
      }
      messages.push({ role: 'user', content: results })
      if (finalText && !finalText.endsWith('\n')) {
        finalText += '\n\n'
        o.onEvent?.({ type: 'text', delta: '\n\n' })
      }
    }
  } catch (e) {
    throw wrapError(e)
  }
  if (o.execTool) {
    finalText += STEP_LIMIT_NOTE
    o.onEvent?.({ type: 'text', delta: STEP_LIMIT_NOTE })
  }
  return finalText
}

export async function listAnthropicModels(cfg: ResolvedConfig): Promise<string[]> {
  try {
    const out: string[] = []
    for await (const m of client(cfg).models.list({ limit: 100 })) out.push(m.id)
    return out
  } catch (e) {
    throw wrapError(e)
  }
}
