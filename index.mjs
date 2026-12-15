// Magpie / OpenCode provider plugin for Bohrium API keys (cpa_…) and plan keys (cpk_…).
//
// - auth.methods: paste a Bohrium API key (magpie keeps it in plugin-auth.json)
// - auth.loader:  returns the OpenAI-compatible base URL and Bearer key
// - auth.usage:   GET /billing/balance → "账户余额" (CNY) + "光子" (photon)
// - config:       declares the provider and the default model

import { PROVIDER, PROVIDER_NAME, BASE_URL, keyOf, usageHook } from "./src/bohrium.mjs"

export const DEFAULT_MODEL = "deepseek-v4.1-flash-1214"

// Default model catalog. Keep the model currently configured in magpie here;
// add more entries from GET /models if you want them in the picker.
export const MODELS = {
  [DEFAULT_MODEL]: {
    id: DEFAULT_MODEL,
    name: "DeepSeek V4.1 Flash 1214",
    limit: { context: 1000000, output: 384000 },
    modalities: { input: ["text", "image"], output: ["text"] },
    reasoning: true,
    attachment: true,
    tool_call: true,
    variants: { low: {}, high: {}, max: {} },
  },
}

export const BohriumPlugin = async () => ({
  config: async (cfg) => {
    cfg.provider ??= {}
    const before = cfg.provider[PROVIDER] ?? {}
    cfg.provider[PROVIDER] = {
      name: PROVIDER_NAME,
      npm: "@ai-sdk/openai-compatible",
      api: BASE_URL,
      ...before,
      options: { baseURL: BASE_URL, ...(before.options ?? {}) },
      models: { ...MODELS, ...(before.models ?? {}) },
    }
  },
  provider: {
    id: PROVIDER,
    models: async (provider) => provider.models,
  },
  auth: {
    provider: PROVIDER,
    methods: [
      {
        type: "api",
        label: "Bohrium API Key（cpa_ 按量 / cpk_ 套餐）",
        labels: { zh: "Bohrium API Key（cpa_ 按量 / cpk_ 套餐）", en: "Bohrium API key (cpa_ pay-as-you-go / cpk_ plan)" },
        placeholder: "cpa_… 或 cpk_…",
      },
    ],
    async loader(getAuth) {
      const auth = await getAuth()
      const key = keyOf(auth)
      if (!key) return {}
      return { baseURL: BASE_URL, apiKey: key }
    },
    usage: usageHook,
  },
})
