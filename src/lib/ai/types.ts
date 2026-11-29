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
