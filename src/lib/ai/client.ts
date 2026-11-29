import { useSettings } from '../../store/settings'
import { getPreset } from './providers'
import { AIError, type ResolvedConfig, type RunOptions } from './types'

export function resolveConfig(providerId?: string): ResolvedConfig {
  const s = useSettings.getState()
  const id = providerId ?? s.aiProvider
  const p = getPreset(id)
  const c = s.providers[id] ?? { apiKey: '', baseURL: '', model: '' }
  return {
    providerId: id,
    protocol: p.protocol,
    apiKey: c.apiKey?.trim() ?? '',
    baseURL: (c.baseURL || p.baseURL).trim(),
    model: (c.model || p.model).trim(),
    visionModel: (c.visionModel ?? p.visionModel)?.trim() || undefined,
    temperature: s.temperature,
  }
}

export function aiReady(cfg = resolveConfig()) {
  const p = getPreset(cfg.providerId)
  return !!cfg.model && !!cfg.baseURL && (!p.needsKey || !!cfg.apiKey)
}

export async function runAI(o: RunOptions, cfg = resolveConfig()): Promise<string> {
  if (!aiReady(cfg)) throw new AIError('还没配置 AI：去「设置 → AI 模型」填入 API Key 即可开启')
  if (cfg.protocol === 'anthropic') return (await import('./anthropic')).runAnthropic(cfg, o)
  return (await import('./openai')).runOpenAI(cfg, o)
}

export async function listModels(cfg = resolveConfig()) {
  if (cfg.protocol === 'anthropic') return (await import('./anthropic')).listAnthropicModels(cfg)
  return (await import('./openai')).listOpenAIModels(cfg)
}

/** Extract the first JSON value from a model reply (tolerates ```json fences and chatter). */
export function extractJSON<T = unknown>(text: string): T {
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/)
  const src = fence ? fence[1] : text
  const start = src.search(/[[{]/)
  if (start < 0) throw new AIError('AI 没有返回有效数据')
  const open = src[start]
  const close = open === '{' ? '}' : ']'
  let depth = 0
  let inStr = false
  for (let i = start; i < src.length; i++) {
    const ch = src[i]
    if (inStr) {
      if (ch === '\\') i++
      else if (ch === '"') inStr = false
      continue
    }
    if (ch === '"') inStr = true
    else if (ch === open) depth++
    else if (ch === close && --depth === 0) return JSON.parse(src.slice(start, i + 1))
  }
  throw new AIError('AI 返回的数据不完整')
}
