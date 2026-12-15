# magpie-bohrium-balance

![Bohrium icon](icon.svg)

把 **Bohrium 模型网关** 接进 Magpie 的供应商插件，并在账号卡片上读取、显示账户余额。

- 按量 Key（`cpa_` 开头）：显示 **账户余额（人民币）** 与 **光子** 数量
- 套餐 Key（`cpk_` 开头）：显示套餐剩余百分比与到期时间
- 兼容 OpenAI Chat Completions：`https://open.bohrium.com/openapi/model-gateway/v1`
- API Key 只保存在 Magpie 自己的 `plugin-auth.json`，插件代码里不含任何密钥

## 余额接口

```http
GET https://open.bohrium.com/openapi/model-gateway/v1/billing/balance
Authorization: Bearer <Bohrium API Key>
Accept: application/json
```

按量 Key 返回示例：

```json
{"balance":"0.00","balance_cny":"0.00","currency":"CNY","photon":33739,"user_id":4803987}
```

套餐 Key 返回 `plan_id`、`remaining_percent`、`expires_at`。

## 安装与登录

```bash
git clone https://github.com/dianxuxiaozi/magpie-bohrium-balance.git
magpie plugin add ./magpie-bohrium-balance
magpie plugin login bohrium api      # 粘贴 cpa_ / cpk_ Key
# 再加一个账号（可选）：
magpie plugin login bohrium api --account second
magpie quota bohrium                 # 看账户卡片 / 余额
```

插件默认暴露当前在用的 `deepseek-v4.1-flash-1214`；要加其他模型，在 `index.mjs` 的 `MODELS` 里补充。

## 卡片窗口

| 窗口 | 取值字段 | 说明 |
|---|---|---|
| 账户余额 | `balance` / `balance_cny` / `currency` | 人民币余额，显示为 `¥0.00`；同时有光子时标记 `aside: true`，只展示、不参与路由排序 |
| 光子 | `photon` | 按量账户的可花费余额，显示为 `33,739 光子`，用于路由排序 |
| 套餐额度 | `remaining_percent` / `expires_at` | 套餐 Key 使用，`used = 100 - remaining_percent`，到期时间写入 `resetsAt` |

## 目录

```
index.mjs                 Magpie / OpenCode 插件入口
src/bohrium.mjs           余额请求、响应到 usage 卡片的转换
test/bohrium.test.mjs     11 条单元测试
```

## 自测

```bash
node --test "test/*.test.mjs"
```

## 排查

- 卡片显示「读取 Bohrium 余额失败」：确认 Key 仍是有效状态，且 Magpie 能直连 `open.bohrium.com`。
- 401 / 403：重新执行 `magpie plugin login bohrium api`。
- `magpie providers` 里应看到 `Bohrium  bohrium`，`magpie quota bohrium --json` 应返回账号的「账户余额」与「光子」窗口。
