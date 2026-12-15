import test from "node:test"
import assert from "node:assert/strict"
import { fetchBalance, usageFromBalance, usageHook, keyOf, maskKey } from "../src/bohrium.mjs"

test("cpa_ balance payload maps to CNY + photon wallet windows", () => {
  const u = usageFromBalance({ balance: "0.00", balance_cny: "0.00", currency: "CNY", photon: 33739, user_id: 4803987 }, { key: "cpa_test" })
  assert.equal(u.plan, "Bohrium 按量付费")
  assert.equal(u.user, "4803987")
  assert.equal(u.signIn, "kept")
  assert.equal(u.windows.length, 2)
  assert.deepEqual(u.windows[0], { name: "账户余额", balance: 0, unit: "CNY", balanceText: "¥0.00", aside: true })
  assert.deepEqual(u.windows[1], { name: "光子", balance: 33739, unit: "光子", balanceText: "33,739 光子" })
})

test("positive CNY balance stays on the card and photon drives routing", () => {
  const u = usageFromBalance({ balance: "12.5", currency: "CNY", photon: 100 }, { key: "cpa_x" })
  assert.equal(u.windows[0].balanceText, "¥12.50")
  assert.equal(u.windows[0].aside, true)
  assert.equal(u.windows[1].balance, 100)
})

test("CNY-only reply is routable instead of aside", () => {
  const u = usageFromBalance({ balance: "12.5", currency: "CNY" }, { key: "cpa_x" })
  assert.equal(u.windows.length, 1)
  assert.equal(u.windows[0].aside, undefined)
  assert.equal(u.windows[0].balance, 12.5)
})

test("cpk_ plan payload maps remaining_percent and expires_at", () => {
  const u = usageFromBalance({ plan_id: "plan-1", remaining_percent: 80, expires_at: "2027-01-01T00:00:00Z" }, { key: "cpk_test" })
  assert.equal(u.plan, "Bohrium 套餐 · plan-1")
  assert.equal(u.windows.length, 1)
  assert.equal(u.windows[0].name, "套餐额度")
  assert.equal(u.windows[0].used, 20)
  assert.equal(u.windows[0].display, "80% 剩余")
  assert.equal(u.windows[0].resetsAt, "2027-01-01T00:00:00.000Z")
})

test("unknown reply throws a readable error", () => {
  assert.throws(() => usageFromBalance({}, { key: "cpa_x" }), /没有余额字段/)
})

test("keyOf and maskKey", () => {
  assert.equal(keyOf({ type: "api", key: " cpa_abcdefgh " }), "cpa_abcdefgh")
  assert.equal(keyOf({ access: "cpk_1234567890" }), "cpk_1234567890")
  assert.equal(keyOf(null), "")
  assert.equal(maskKey("cpa_1234567890abcdefghijklmnopqrstuvwxyz"), "cpa_…wxyz")
})

test("fetchBalance sends Bearer key and parses JSON", async () => {
  let seen
  const fetchImpl = async (url, init) => {
    seen = { url, init }
    return { ok: true, status: 200, text: async () => JSON.stringify({ balance: "0.00", currency: "CNY", photon: 7, user_id: 1 }) }
  }
  const out = await fetchBalance("cpa_abc", { baseURL: "https://open.bohrium.com/openapi/model-gateway/v1", fetchImpl })
  assert.equal(seen.url, "https://open.bohrium.com/openapi/model-gateway/v1/billing/balance")
  assert.equal(seen.init.headers.Authorization, "Bearer cpa_abc")
  assert.equal(seen.init.headers.Accept, "application/json")
  assert.equal(out.photon, 7)
})

test("fetchBalance reports HTTP status and API message", async () => {
  const fetchImpl = async () => ({ ok: false, status: 401, text: async () => JSON.stringify({ error: { message: "invalid api key" } }) })
  await assert.rejects(() => fetchBalance("bad", { fetchImpl }), (e) => e.status === 401 && /401.*invalid api key/.test(e.message))
})

test("usageHook returns error + expired on 401", async () => {
  const fetchImpl = async () => ({ ok: false, status: 401, text: async () => JSON.stringify({ error: { message: "invalid api key" } }) })
  const old = globalThis.fetch
  globalThis.fetch = fetchImpl
  try {
    const u = await usageHook(async () => ({ type: "api", key: "cpa_bad" }), {})
    assert.equal(u.signIn, "expired")
    assert.match(u.error, /读取 Bohrium 余额失败|Bohrium 余额接口返回 401/)
  } finally { globalThis.fetch = old }
})

test("usageHook returns a live usage card", async () => {
  const old = globalThis.fetch
  globalThis.fetch = async () => ({ ok: true, status: 200, text: async () => JSON.stringify({ balance: "0.00", currency: "CNY", photon: 1234, user_id: 4803987 }) })
  try {
    const u = await usageHook(async () => ({ type: "api", key: "cpa_ok" }), {})
    assert.equal(u.windows[1].balance, 1234)
    assert.equal(u.windows[1].balanceText, "1,234 光子")
  } finally { globalThis.fetch = old }
})

test("plugin entry declares Bohrium provider, api auth and usage hook", async () => {
  const { BohriumPlugin, MODELS } = await import("../index.mjs")
  const hooks = await BohriumPlugin()
  assert.equal(hooks.provider.id, "bohrium")
  assert.equal(hooks.auth.provider, "bohrium")
  assert.equal(hooks.auth.usage, usageHook)
  assert.equal(hooks.auth.methods[0].type, "api")
  const cfg = {}
  await hooks.config(cfg)
  assert.equal(cfg.provider.bohrium.npm, "@ai-sdk/openai-compatible")
  assert.ok(cfg.provider.bohrium.models["deepseek-v4.1-flash-1214"])
  assert.equal(MODELS["deepseek-v4.1-flash-1214"].limit.context, 1000000)
  const loader = await hooks.auth.loader(async () => ({ type: "api", key: "cpa_xyz" }))
  assert.deepEqual(loader, { baseURL: "https://open.bohrium.com/openapi/model-gateway/v1", apiKey: "cpa_xyz" })
})

