export interface ToolDef {
  name: string
  description: string
  parameters: Record<string, unknown> // JSON schema (object)
}

export interface HistoryMsg {
  role: 'user' | 'assistant'
  text: string
  images?: string[] // data URLs
}

export type AgentEvent =
  | { type: 'text'; delta: string }
  | { type: 'reasoning'; delta: string }
  | { type: 'tool_start'; id: string; name: string; args: string }
  | { type: 'tool_end'; id: string; result: string; error?: boolean }

export interface ToolExecResult {
  output: unknown
  error?: boolean
}

export interface RunOptions {
  system: string
  history: HistoryMsg[]
  tools?: ToolDef[]
  execTool?: (id: string, name: string, args: unknown) => Promise<ToolExecResult>
  onEvent?: (e: AgentEvent) => void
  signal?: AbortSignal
  vision?: boolean
  maxSteps?: number
  /** Ask for a JSON-only answer (best effort). */
  json?: boolean
  /** Token budget for the whole request; older tool results are trimmed inside the loop to stay under it. */
  maxContextTokens?: number
}

export const STEP_LIMIT_NOTE = '\n\n（这次需要的步骤比较多，我先停在这里。回复「继续」我会接着做。）'

/** Heuristic: did the provider reject the request for being too long? */
export function isContextError(e: unknown) {
  const err = e as { status?: number; message?: string }
  const msg = String(err?.message ?? '')
  return (err?.status === 400 || err?.status === 413 || err?.status === undefined) && /context|token|too long|maximum|length|exceed|超出|过长|长度/i.test(msg)
}

export interface ResolvedConfig {
  providerId: string
  protocol: 'openai' | 'anthropic'
  apiKey: string
  baseURL: string
  model: string
  visionModel?: string
  temperature: number
}

export class AIError extends Error {
  status?: number
  constructor(msg: string, status?: number) {
    super(msg)
    this.status = status
  }
}
