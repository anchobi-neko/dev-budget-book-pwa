// `npm run dev` で起動したローカルWorkerに対する通しテスト
// 使い方: BASE=http://localhost:8787 MCP_TOKEN=local-mcp-token SYNC_TOKEN=local-sync-token node test/e2e.mjs
import assert from 'node:assert/strict'

const BASE = process.env.BASE ?? 'http://localhost:8787'
const MCP_TOKEN = process.env.MCP_TOKEN ?? 'local-mcp-token'
const SYNC_TOKEN = process.env.SYNC_TOKEN ?? 'local-sync-token'

const month = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo' }).format(new Date()).slice(0, 7)
// 前回の実行で記録された時刻より後から送る（古いスナップショットは拒否される仕様のため）
const status = await fetch(`${BASE}/api/status`, { headers: { Authorization: `Bearer ${SYNC_TOKEN}` } }).then((res) => res.json())
let clock = Math.max(Date.now(), status.exportedAt ? Date.parse(status.exportedAt) : 0)
const nextExportedAt = () => new Date(clock += 1000).toISOString()

const data = {
  categories: [{ id: 'cat-food', name: '食費' }, { id: 'cat-hobby', name: '趣味' }],
  paymentMethods: [{ id: 'pay-cash', name: '現金' }],
  budgets: [
    { id: `${month}_cat-food`, month, categoryId: 'cat-food', amount: 40000 },
    { id: `${month}_cat-hobby`, month, categoryId: 'cat-hobby', amount: 10000 }
  ],
  expenses: [
    { id: 'e1', date: `${month}-01`, amount: 3000, refundAmount: 1000, categoryId: 'cat-food', place: '焼肉_100%店', paymentMethod: '現金', memo: '割り勘', createdAt: '2026-01-01T00:00:00Z' },
    { id: 'e2', date: `${month}-02`, amount: 1200, refundAmount: 0, categoryId: 'cat-hobby', paymentMethod: '現金', memo: '本', createdAt: '2026-01-02T00:00:00Z' },
    { id: 'e3', date: `${month}-02`, amount: 800, refundAmount: 0, categoryId: 'cat-gone', paymentMethod: '現金', memo: '', createdAt: '2026-01-02T01:00:00Z' }
  ]
}

const envelope = (payload, exportedAt = nextExportedAt()) =>
  JSON.stringify({ format: 'yohaku-budget-backup', version: 1, exportedAt, data: payload })

async function put(payload, { token = SYNC_TOKEN, query = '', exportedAt } = {}) {
  const res = await fetch(`${BASE}/api/snapshot${query}`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: envelope(payload, exportedAt)
  })
  return { status: res.status, body: await res.json() }
}

let rpcId = 0
async function rpc(method, params, { token = MCP_TOKEN, notification = false } = {}) {
  const res = await fetch(`${BASE}/mcp`, {
    method: 'POST',
    headers: { 'X-API-Key': token, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', ...(notification ? {} : { id: ++rpcId }), method, params })
  })
  return { status: res.status, body: res.status === 200 ? await res.json() : await res.text() }
}

async function callTool(name, args = {}) {
  const { body } = await rpc('tools/call', { name, arguments: args })
  const result = body.result
  return { isError: !!result.isError, text: result.content[0].text, value: result.isError ? null : JSON.parse(result.content[0].text) }
}

const steps = []
const step = async (label, fn) => { await fn(); steps.push(label); console.log(`✓ ${label}`) }

await step('認証なし・誤ったキーは401', async () => {
  assert.equal((await put(data, { token: 'wrong' })).status, 401)
  assert.equal((await rpc('ping', {}, { token: 'wrong' })).status, 401)
  assert.equal((await fetch(`${BASE}/mcp`, { method: 'POST', body: '{}' })).status, 401)
})

await step('同期でテスト用データに置き換わる（前回の残りも消える）', async () => {
  const { status, body } = await put(data, { query: '?force=1' })
  assert.equal(status, 200)
  assert.equal(body.status, 'ok')
  const overview = await callTool('get_overview')
  assert.equal(overview.value.expense_count, data.expenses.length)
})

await step('同じ内容の再同期は書き込み0件', async () => {
  const { body } = await put(data)
  assert.equal(body.upserted, 0)
  assert.equal(body.deleted, 0)
})

await step('変更・削除の差分だけ書き込む', async () => {
  const changed = { ...data, expenses: [{ ...data.expenses[0], amount: 3500 }, data.expenses[1]] }
  const { body } = await put(changed)
  assert.deepEqual([body.upserted, body.deleted], [1, 1])
  assert.deepEqual([(await put(data)).body.upserted, (await put(data)).body.deleted], [2, 0])
})

await step('古いスナップショットは409で拒否', async () => {
  const { status, body } = await put(data, { exportedAt: '2000-01-01T00:00:00.000Z' })
  assert.equal(status, 409)
  assert.equal(body.status, 'stale')
})

await step('空の端末からの上書きは409で拒否', async () => {
  const empty = { ...data, expenses: [] }
  const { status, body } = await put(empty)
  assert.equal(status, 409)
  assert.equal(body.status, 'refused_empty')
})

await step('壊れたスナップショットは400', async () => {
  const res = await fetch(`${BASE}/api/snapshot`, { method: 'PUT', headers: { Authorization: `Bearer ${SYNC_TOKEN}` }, body: '{"format":"x"}' })
  assert.equal(res.status, 400)
})

await step('GET /api/snapshot で同じデータが戻る', async () => {
  const res = await fetch(`${BASE}/api/snapshot`, { headers: { Authorization: `Bearer ${SYNC_TOKEN}` } })
  const backup = await res.json()
  assert.equal(backup.format, 'yohaku-budget-backup')
  const byId = (items) => items.slice().sort((a, b) => a.id.localeCompare(b.id))
  for (const key of ['categories', 'paymentMethods', 'budgets', 'expenses']) {
    assert.deepEqual(byId(backup.data[key]), byId(data[key]), key)
  }
})

await step('CORS: 許可したオリジンだけ通す', async () => {
  const ok = await fetch(`${BASE}/api/snapshot`, { method: 'OPTIONS', headers: { Origin: 'https://anchobi-neko.github.io' } })
  assert.equal(ok.headers.get('access-control-allow-origin'), 'https://anchobi-neko.github.io')
  const ng = await fetch(`${BASE}/api/snapshot`, { method: 'OPTIONS', headers: { Origin: 'https://evil.example' } })
  assert.equal(ng.headers.get('access-control-allow-origin'), null)
})

await step('MCP initialize / 通知 / tools/list / GETは405', async () => {
  const init = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'e2e', version: '0' } })
  assert.equal(init.body.result.protocolVersion, '2025-06-18')
  assert.ok(init.body.result.capabilities.tools)
  assert.equal((await rpc('notifications/initialized', undefined, { notification: true })).status, 202)
  const list = await rpc('tools/list', {})
  assert.deepEqual(list.body.result.tools.map((tool) => tool.name), ['get_overview', 'get_month_summary', 'list_expenses', 'get_monthly_trend'])
  assert.equal((await fetch(`${BASE}/mcp`, { headers: { 'X-API-Key': MCP_TOKEN } })).status, 405)
  assert.equal((await rpc('nope', {})).body.error.code, -32601)
})

await step('get_overview', async () => {
  const { value } = await callTool('get_overview')
  assert.equal(value.expense_count, 3)
  assert.deepEqual(value.categories.sort(), ['趣味', '食費'].sort())
  assert.ok(value.last_synced_at)
})

await step('get_month_summary: 返金を差し引き、削除済みカテゴリも数える', async () => {
  const { value } = await callTool('get_month_summary', { month })
  assert.equal(value.total_budget, 50000)
  assert.equal(value.total_spent, 2000 + 1200 + 800)
  assert.equal(value.total_refunds, 1000)
  const food = value.categories.find((item) => item.category === '食費')
  assert.deepEqual([food.spent, food.remaining, food.usage_rate_percent], [2000, 38000, 5])
  assert.ok(value.categories.some((item) => item.category === '削除済みカテゴリ' && item.spent === 800))
  assert.equal((await callTool('get_month_summary')).value.month, month)
})

await step('list_expenses: 絞り込みとキーワードのエスケープ', async () => {
  assert.equal((await callTool('list_expenses')).value.matched_count, 3)
  const food = (await callTool('list_expenses', { category: '食費' })).value
  assert.deepEqual([food.matched_count, food.matched_total_spent, food.expenses[0].net_amount], [1, 2000, 2000])
  assert.equal((await callTool('list_expenses', { keyword: '_100%' })).value.matched_count, 1)
  assert.equal((await callTool('list_expenses', { keyword: '%' })).value.matched_count, 1)
  const limited = (await callTool('list_expenses', { limit: 1 })).value
  assert.deepEqual([limited.returned_count, limited.truncated], [1, true])
})

await step('get_monthly_trend', async () => {
  const { value } = await callTool('get_monthly_trend', { months: 3 })
  assert.equal(value.months.length, 3)
  const current = value.months.at(-1)
  assert.deepEqual([current.month, current.total_spent, current.by_category['食費']], [month, 4000, 2000])
})

await step('不正な引数は isError で日本語のメッセージ', async () => {
  const bad = await callTool('get_month_summary', { month: '2026/12' })
  assert.ok(bad.isError && bad.text.includes('month'))
  const unknown = await callTool('list_expenses', { category: '存在しない' })
  assert.ok(unknown.isError && unknown.text.includes('食費'))
})

console.log(`\nall ${steps.length} steps passed`)
