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
}

export const PROVIDERS: ProviderPreset[] = [
  {
    id: 'deepseek',
    name: 'DeepSeek',
    protocol: 'openai',
    baseURL: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
    models: ['deepseek-chat', 'deepseek-reasoner'],
    keyUrl: 'https://platform.deepseek.com/api_keys',
    needsKey: true,
    vision: false,
    note: '便宜好用，国内直连。不支持识图，识图可换通义 / 智谱 / 硅基流动的视觉模型。',
  },
  {
    id: 'qwen',
    name: '通义千问',
    protocol: 'openai',
    baseURL: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    model: 'qwen-plus',
    models: ['qwen-plus', 'qwen-max', 'qwen-turbo', 'qwen-vl-plus', 'qwen-vl-max'],
    visionModel: 'qwen-vl-plus',
    keyUrl: 'https://bailian.console.aliyun.com/?apiKey=1',
    needsKey: true,
    vision: true,
    note: '阿里云百炼，新用户有免费额度，支持识图。',
  },
  {
    id: 'zhipu',
    name: '智谱 GLM',
    protocol: 'openai',
    baseURL: 'https://open.bigmodel.cn/api/paas/v4',
    model: 'glm-4-flash',
    models: ['glm-4-flash', 'glm-4-plus', 'glm-4v-flash', 'glm-4v-plus'],
    visionModel: 'glm-4v-flash',
    keyUrl: 'https://open.bigmodel.cn/usercenter/apikeys',
    needsKey: true,
    vision: true,
    note: 'glm-4-flash / glm-4v-flash 免费，学生党友好。',
  },
  {
    id: 'siliconflow',
    name: '硅基流动',
    protocol: 'openai',
    baseURL: 'https://api.siliconflow.cn/v1',
    model: 'deepseek-ai/DeepSeek-V3',
    models: ['deepseek-ai/DeepSeek-V3', 'Qwen/Qwen2.5-72B-Instruct', 'Qwen/Qwen2.5-VL-72B-Instruct'],
    visionModel: 'Qwen/Qwen2.5-VL-72B-Instruct',
    keyUrl: 'https://cloud.siliconflow.cn/account/ak',
    needsKey: true,
    vision: true,
    note: '聚合开源模型，有免费模型可用。',
  },
  {
    id: 'moonshot',
    name: 'Kimi',
    protocol: 'openai',
    baseURL: 'https://api.moonshot.cn/v1',
    model: 'moonshot-v1-8k',
    models: ['moonshot-v1-8k', 'moonshot-v1-32k', 'moonshot-v1-8k-vision-preview'],
    visionModel: 'moonshot-v1-8k-vision-preview',
    keyUrl: 'https://platform.moonshot.cn/console/api-keys',
    needsKey: true,
    vision: true,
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
    note: '工具调用与分析能力最强。Haiku 5.5 价格极低，适合日常记账；Opus 5.5 适合深度月报。',
  },
  {
    id: 'openai',
    name: 'OpenAI',
    protocol: 'openai',
    baseURL: 'https://api.openai.com/v1',
    model: 'gpt-5-mini',
    models: ['gpt-5-mini', 'gpt-5', 'gpt-4.1-mini'],
    keyUrl: 'https://platform.openai.com/api-keys',
    needsKey: true,
    vision: true,
  },
  {
    id: 'gemini',
    name: 'Gemini',
    protocol: 'openai',
    baseURL: 'https://generativelanguage.googleapis.com/v1beta/openai',
    model: 'gemini-2.5-flash',
    models: ['gemini-2.5-flash', 'gemini-2.5-pro'],
    keyUrl: 'https://aistudio.google.com/apikey',
    needsKey: true,
    vision: true,
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    protocol: 'openai',
    baseURL: 'https://openrouter.ai/api/v1',
    model: 'deepseek/deepseek-chat',
    models: ['deepseek/deepseek-chat', 'google/gemini-2.5-flash', 'anthropic/claude-haiku-5.5'],
    keyUrl: 'https://openrouter.ai/keys',
    needsKey: true,
    vision: true,
  },
  {
    id: 'ollama',
    name: 'Ollama 本地',
    protocol: 'openai',
    baseURL: 'http://localhost:11434/v1',
    model: 'qwen2.5:7b',
    models: ['qwen2.5:7b', 'llama3.1:8b', 'qwen2.5vl:7b'],
    needsKey: false,
    vision: true,
    note: '完全离线。需以 OLLAMA_ORIGINS=* 启动 Ollama 以允许浏览器访问。',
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
    note: '任何 OpenAI 兼容接口（中转站、OneAPI、LM Studio 等）。',
  },
]

export const getPreset = (id: string) => PROVIDERS.find((p) => p.id === id) ?? PROVIDERS[0]
