// Provider presets — verified against the official docs in November 2026.
// Official providers have their endpoint preset; the Base URL only shows under "高级设置".

export type Protocol = 'openai' | 'anthropic'

export interface ProviderPreset {
  id: string
  name: string
  protocol: Protocol
  baseURL: string
  model: string
  models: string[]
  visionModel?: string
  keyUrl?: string
  needsKey: boolean
  note?: string
  vision: boolean
  /** official endpoint: hide Base URL behind "advanced" */
  official: boolean
}

export const PROVIDERS: ProviderPreset[] = [
  {
    id: 'deepseek',
    name: 'DeepSeek',
    protocol: 'openai',
    baseURL: 'https://api.deepseek.com',
    model: 'deepseek-flash',
    models: ['deepseek-flash', 'deepseek-v4-pro'],
    visionModel: 'deepseek-flash',
    keyUrl: 'https://platform.deepseek.com/api_keys',
    needsKey: true,
    vision: true,
    official: true,
    note: 'deepseek-flash（V4.1 Flash）便宜快速，支持识图；deepseek-v4-pro 更强但只支持文本。旧的 deepseek-chat / deepseek-reasoner 已于 2026 年 7 月下线。',
  },
  {
    id: 'qwen',
    name: '通义千问',
    protocol: 'openai',
    baseURL: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    model: 'qwen-plus',
    models: ['qwen-plus', 'qwen-flash', 'qwen4-max', 'qwen3-vl-plus', 'qwen3-vl-flash'],
    visionModel: 'qwen3-vl-plus',
    keyUrl: 'https://bailian.console.aliyun.com/?tab=model#/api-key',
    needsKey: true,
    vision: true,
    official: true,
    note: '阿里云百炼（北京地域），新用户有免费额度。qwen-plus / qwen-flash 自动指向最新版本，识图使用 qwen3-vl-plus。',
  },
  {
    id: 'zhipu',
    name: '智谱 GLM',
    protocol: 'openai',
    baseURL: 'https://open.bigmodel.cn/api/paas/v4',
    model: 'glm-4.7-flash',
    models: ['glm-4.7-flash', 'glm-5.3', 'glm-5.3-flash', 'glm-4.6v-flash'],
    visionModel: 'glm-4.6v-flash',
    keyUrl: 'https://bigmodel.cn/usercenter/proj-mgmt/apikeys',
    needsKey: true,
    vision: true,
    official: true,
    note: 'glm-4.7-flash（文本）和 glm-4.6v-flash（识图）永久免费，学生党首选；免费模型并发为 1。',
  },
  {
    id: 'doubao',
    name: '豆包',
    protocol: 'openai',
    baseURL: 'https://ark.cn-beijing.volces.com/api/v3',
    model: 'doubao-seed-2-1-lite-260915',
    models: ['doubao-seed-2-1-lite-260915', 'doubao-seed-2-1-pro-260915', 'doubao-seed-2-1-turbo-260628'],
    visionModel: 'doubao-seed-2-1-lite-260915',
    keyUrl: 'https://console.volcengine.com/ark/region:cn-beijing/apiKey',
    needsKey: true,
    vision: true,
    official: true,
    note: '火山方舟。需先在控制台「开通管理」里开通对应模型；Seed 2.1 系列都支持识图。',
  },
  {
    id: 'siliconflow',
    name: '硅基流动',
    protocol: 'openai',
    baseURL: 'https://api.siliconflow.cn/v1',
    model: 'deepseek-ai/DeepSeek-V4.1-Flash',
    models: ['deepseek-ai/DeepSeek-V4.1-Flash', 'zai-org/GLM-5.3-Flash', 'Qwen/Qwen3.8-27B', 'Qwen/Qwen3-VL-32B-Instruct'],
    visionModel: 'deepseek-ai/DeepSeek-V4.1-Flash',
    keyUrl: 'https://cloud.siliconflow.cn/account/ak',
    needsKey: true,
    vision: true,
    official: true,
    note: '聚合多家开源模型，按量计费，新用户有赠送额度。',
  },
  {
    id: 'moonshot',
    name: 'Kimi',
    protocol: 'openai',
    baseURL: 'https://api.moonshot.cn/v1',
    model: 'kimi-k2.6',
    models: ['kimi-k2.6', 'kimi-k3'],
    visionModel: 'kimi-k2.6',
    keyUrl: 'https://platform.moonshot.cn/console/api-keys',
    needsKey: true,
    vision: true,
    official: true,
    note: 'kimi-k2.6 支持识图、256K 上下文。旧的 moonshot-v1 与 kimi-k2 系列已下线。',
  },
  {
    id: 'anthropic',
    name: 'Claude',
    protocol: 'anthropic',
    baseURL: 'https://api.anthropic.com',
    model: 'claude-opus-5-5',
    models: ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-fable-5-2'],
    keyUrl: 'https://platform.claude.com/settings/keys',
    needsKey: true,
    vision: true,
    official: true,
    note: '工具调用与分析能力最强。Haiku 5.5 价格很低，适合日常记账；Opus 5.5 适合深度月报。',
  },
  {
    id: 'openai',
    name: 'OpenAI',
    protocol: 'openai',
    baseURL: 'https://api.openai.com/v1',
    model: 'gpt-6-luna',
    models: ['gpt-6-luna', 'gpt-6.2-sol', 'gpt-6.2-astra'],
    keyUrl: 'https://platform.openai.com/api-keys',
    needsKey: true,
    vision: true,
    official: true,
    note: 'gpt-6-luna 最便宜，gpt-6.2-sol 均衡，gpt-6.2-astra 最强；均支持识图。',
  },
  {
    id: 'gemini',
    name: 'Gemini',
    protocol: 'openai',
    baseURL: 'https://generativelanguage.googleapis.com/v1beta/openai',
    model: 'gemini-3.8-flash',
    models: ['gemini-3.8-flash', 'gemini-3.6-flash'],
    keyUrl: 'https://aistudio.google.com/apikey',
    needsKey: true,
    vision: true,
    official: true,
    note: '国内网络通常无法直连。gemini-2.0 / 2.5 系列已停用。',
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    protocol: 'openai',
    baseURL: 'https://openrouter.ai/api/v1',
    model: 'openrouter/auto',
    models: ['openrouter/auto'],
    keyUrl: 'https://openrouter.ai/keys',
    needsKey: true,
    vision: true,
    official: true,
    note: '一个 Key 调用多家模型。openrouter/auto 会自动选择模型，也可以点「获取模型列表」挑选具体模型。',
  },
  {
    id: 'ollama',
    name: 'Ollama 本地',
    protocol: 'openai',
    baseURL: 'http://localhost:11434/v1',
    model: 'qwen3:8b',
    models: ['qwen3:8b', 'qwen3-vl:8b'],
    needsKey: false,
    vision: true,
    official: false,
    note: '完全离线。需以 OLLAMA_ORIGINS=* 启动 Ollama 以允许浏览器访问；模型名以你本地 ollama list 为准。',
  },
  {
    id: 'custom',
    name: '自定义',
    protocol: 'openai',
    baseURL: '',
    model: '',
    models: [],
    needsKey: false,
    vision: true,
    official: false,
    note: '任何 OpenAI 兼容接口（中转站、OneAPI、LM Studio 等）。',
  },
]

export const getPreset = (id: string) => PROVIDERS.find((p) => p.id === id) ?? PROVIDERS[0]

/**
 * Model ids that providers have shut down. Saved configs that still point at them
 * are reset to the preset default on load.
 */
export const RETIRED_MODELS = new Set([
  'deepseek-chat',
  'deepseek-reasoner',
  'deepseek-v4-flash-vision-exp',
  'glm-4-flash',
  'glm-4-plus',
  'glm-4v-flash',
  'glm-4v-plus',
  'glm-4.5-flash',
  'moonshot-v1-8k',
  'moonshot-v1-32k',
  'moonshot-v1-128k',
  'moonshot-v1-8k-vision-preview',
  'kimi-k2-0905-preview',
  'kimi-k2-turbo-preview',
  'gemini-2.0-flash',
  'gemini-2.5-flash',
  'gemini-2.5-pro',
  'gpt-4.1-mini',
  'deepseek-ai/DeepSeek-V3',
  'Qwen/Qwen2.5-72B-Instruct',
  'Qwen/Qwen2.5-VL-72B-Instruct',
  'deepseek/deepseek-chat',
])

/** Endpoints this app used to preset; a saved value equal to one of these is treated as "default". */
export const OLD_DEFAULT_URLS = new Set(['https://api.deepseek.com/v1'])
