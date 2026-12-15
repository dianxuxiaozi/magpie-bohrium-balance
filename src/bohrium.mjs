// Bohrium model gateway: balance and usage card helpers.
//
// Docs: GET <base>/billing/balance with `Authorization: Bearer <key>`.
//   cpa_ (pay-as-you-go): { balance: "0.00", balance_cny: "0.00", currency: "CNY", photon: 33739, user_id: 4803987 }
//   cpk_ (plan):          { plan_id, remaining_percent, expires_at }

export const PROVIDER = "bohrium"
export const PROVIDER_NAME = "Bohrium"
export const BASE_URL = "https://open.bohrium.com/openapi/model-gateway/v1"

// Key extraction: magpie stores an api sign-in as { type: "api", key }, while
// OpenCode-style auth records may carry the secret in access/apiKey.
export function keyOf(auth) {
  if (!auth || typeof auth !== "object") return ""
  return String(auth.key ?? auth.access ?? auth.apiKey ?? "").trim()
}

export function maskKey(key) {
  const k = String(key ?? "")
  if (!k) return "Bohrium"
  if (k.length <= 10) return `${k.slice(0, 2)}…${k.slice(-2)}`
  return `${k.slice(0, 4)}…${k.slice(-4)}`
}

export function fmtNumber(n, maxDigits = 2) {
  const v = Number(n)
  if (!Number.isFinite(v)) return String(n ?? "")
  return v.toLocaleString("en-US", { maximumFractionDigits: maxDigits })
}

function finite(v) {
  if (typeof v === "number" && Number.isFinite(v)) return v
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v)
    if (Number.isFinite(n)) return n
  }
  return undefined
}

export function normalizeBalancePayload(data) {
  const d = data && typeof data === "object" && !Array.isArray(data) ? data : {}
  const currency = String(d.currency || "CNY").toUpperCase()
  const symbol = currency === "CNY" ? "¥" : currency === "USD" ? "$" : currency === "EUR" ? "€" : ""
  return {
    raw: d,
    currency,
    symbol,
    balance: finite(d.balance) ?? finite(d.balance_cny),
    photon: finite(d.photon),
    remainingPercent: finite(d.remaining_percent),
    planId: d.plan_id != null ? String(d.plan_id) : undefined,
    expiresAt: d.expires_at,
    userId: d.user_id ?? d.userId ?? d.uid,
  }
}

// Map the Bohrium billing reply to magpie's auth.usage card shape.
// `balance` window without `used` is a prepaid wallet: magpie shows it as
// "<amount> <unit> left" and routes by it. The photon wallet is the one
// that counts for routing on a pay-as-you-go key; a zero CNY balance is
// marked aside so it stays on the card without benching the account.
export function usageFromBalance(data, { key = "" } = {}) {
  const n = normalizeBalancePayload(data)
  const windows = []
  const user = n.userId != null && String(n.userId).trim() ? String(n.userId) : maskKey(key)
  const isPlan = String(key).startsWith("cpk_") || n.planId !== undefined || n.remainingPercent !== undefined

  if (n.remainingPercent !== undefined) {
    const left = Math.max(0, Math.min(100, n.remainingPercent))
    const window = {
      name: "套餐额度",
      used: Math.max(0, Math.min(100, 100 - left)),
      unit: "%",
      display: `${fmtNumber(left, 2)}% 剩余`,
    }
    if (n.expiresAt) {
      let t = NaN
      if (typeof n.expiresAt === "number") t = n.expiresAt < 1e12 ? n.expiresAt * 1000 : n.expiresAt
      else {
        const num = Number(n.expiresAt)
        t = Number.isFinite(num) && String(n.expiresAt).trim() !== "" ? (num < 1e12 ? num * 1000 : num) : Date.parse(n.expiresAt)
      }
      if (!Number.isNaN(t)) window.resetsAt = new Date(t).toISOString()
    }
    windows.push(window)
    let plan = "Bohrium 套餐"
    if (n.planId) plan = `Bohrium 套餐 · ${n.planId}`
    return { plan, user, windows, signIn: "kept" }
  }

  const hasPhoton = n.photon !== undefined
  if (n.balance !== undefined) {
    const window = {
      name: "账户余额",
      balance: Math.max(0, n.balance),
      unit: n.currency,
      balanceText: `${n.symbol}${n.balance.toFixed(2)}`,
    }
    if (hasPhoton) window.aside = true
    windows.push(window)
  }
  if (hasPhoton) {
    windows.push({
      name: "光子",
      balance: Math.max(0, n.photon),
      unit: "光子",
      balanceText: `${fmtNumber(n.photon, 2)} 光子`,
    })
  }
  if (windows.length === 0) {
    throw new Error("Bohrium 返回中没有余额字段（balance / photon / remaining_percent）")
  }
  return { plan: isPlan ? "Bohrium 套餐" : "Bohrium 按量付费", user, windows, signIn: "kept" }
}

export async function fetchBalance(key, { baseURL = BASE_URL, fetchImpl = globalThis.fetch, signal } = {}) {
  if (!key) {
    const err = new Error("尚未登录：请先添加 Bohrium API Key")
    err.status = 401
    throw err
  }
  const url = `${String(baseURL || BASE_URL).replace(/\/+$/, "")}/billing/balance`
  let res
  try {
    res = await fetchImpl(url, {
      method: "GET",
      headers: { Authorization: `Bearer ${key}`, Accept: "application/json" },
      signal,
    })
  } catch (e) {
    throw new Error(`请求 Bohrium 余额接口失败：${e?.message ?? e}`)
  }
  const text = await res.text()
  let json
  try { json = JSON.parse(text) } catch {}
  if (!res.ok) {
    const detail = json?.error?.message || json?.message || (typeof json?.error === "string" ? json.error : "") || text.slice(0, 200) || `HTTP ${res.status}`
    const err = new Error(`Bohrium 余额接口返回 ${res.status}：${detail}`)
    err.status = res.status
    throw err
  }
  if (!json || typeof json !== "object" || Array.isArray(json)) {
    throw new Error("Bohrium 余额接口返回的不是 JSON 对象")
  }
  return json
}

export async function usageHook(getAuth, provider, opts = {}) {
  let key = ""
  try {
    const auth = await getAuth()
    key = keyOf(auth)
    if (!key) return { error: "尚未登录", signIn: "kept" }
    const baseURL = provider?.options?.baseURL || provider?.api?.url || BASE_URL
    const data = await fetchBalance(key, { baseURL, signal: opts?.signal })
    return usageFromBalance(data, { key })
  } catch (e) {
    return {
      error: e?.message?.startsWith("Bohrium") || e?.message?.startsWith("请求 Bohrium") ? e.message : `读取 Bohrium 余额失败：${e?.message ?? e}`,
      signIn: e?.status === 401 || e?.status === 403 ? "expired" : "kept",
    }
  }
}
