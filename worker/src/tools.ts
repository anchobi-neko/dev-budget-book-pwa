import { getMeta } from './store'

const DELETED_CATEGORY = '削除済みカテゴリ'

export class ToolInputError extends Error {}

export interface ToolDefinition {
  name: string
  title: string
  description: string
  inputSchema: Record<string, unknown>
  run: (db: D1Database, args: Record<string, unknown>) => Promise<unknown>
}

function tokyoToday(): string {
  // sv-SE は YYYY-MM-DD 形式で返る
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo' }).format(new Date())
}

function optionalString(args: Record<string, unknown>, key: string, pattern?: RegExp, hint?: string): string | undefined {
  const value = args[key]
  if (value === undefined || value === null || value === '') return undefined
  if (typeof value !== 'string' || (pattern && !pattern.test(value))) {
    throw new ToolInputError(`${key} の形式が正しくありません${hint ? `（${hint}）` : ''}`)
  }
  return value
}

function optionalInt(args: Record<string, unknown>, key: string, fallback: number, min: number, max: number): number {
  const value = args[key]
  if (value === undefined || value === null) return fallback
  if (typeof value !== 'number' || !Number.isInteger(value)) throw new ToolInputError(`${key} は整数で指定してください`)
  return Math.min(max, Math.max(min, value))
}

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/
const DATE = /^\d{4}-\d{2}-\d{2}$/

function rate(spent: number, budget: number): number | null {
  return budget > 0 ? Math.round((spent / budget) * 1000) / 10 : null
}

function shiftMonth(month: string, delta: number): string {
  const [year, monthNumber] = month.split('-').map(Number)
  const date = new Date(Date.UTC(year, monthNumber - 1 + delta, 1))
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`
}

function daysInMonth(month: string): number {
  const [year, monthNumber] = month.split('-').map(Number)
  return new Date(Date.UTC(year, monthNumber, 0)).getUTCDate()
}

async function categoryNames(db: D1Database): Promise<Map<string, string>> {
  const { results } = await db.prepare('SELECT id, name FROM categories').all<{ id: string; name: string }>()
  return new Map(results.map((row) => [row.id, row.name]))
}

async function resolveCategoryId(db: D1Database, name: string): Promise<string> {
  const row = await db.prepare('SELECT id FROM categories WHERE name = ?').bind(name).first<{ id: string }>()
  if (!row) {
    const names = [...(await categoryNames(db)).values()]
    throw new ToolInputError(`カテゴリ「${name}」は存在しません。使えるカテゴリ: ${names.join('、')}`)
  }
  return row.id
}

async function getOverview(db: D1Database) {
  const [meta, categories, methods, stats, budgetMonths] = await Promise.all([
    getMeta(db),
    db.prepare('SELECT name FROM categories ORDER BY name').all<{ name: string }>(),
    db.prepare('SELECT name FROM payment_methods ORDER BY name').all<{ name: string }>(),
    db.prepare('SELECT COUNT(*) AS count, MIN(date) AS first_date, MAX(date) AS last_date FROM expenses')
      .first<{ count: number; first_date: string | null; last_date: string | null }>(),
    db.prepare('SELECT DISTINCT month FROM budgets ORDER BY month').all<{ month: string }>()
  ])

  return {
    today_jst: tokyoToday(),
    last_synced_at: meta.synced_at ?? null,
    note: 'このデータは家計簿PWA（余白）から同期された写しです。last_synced_at より後にPWAで記録された支出はまだ含まれていません。',
    expense_count: stats?.count ?? 0,
    first_expense_date: stats?.first_date ?? null,
    last_expense_date: stats?.last_date ?? null,
    months_with_budget: budgetMonths.results.map((row) => row.month),
    categories: categories.results.map((row) => row.name),
    payment_methods: methods.results.map((row) => row.name)
  }
}

async function getMonthSummary(db: D1Database, args: Record<string, unknown>) {
  const today = tokyoToday()
  const month = optionalString(args, 'month', MONTH, 'YYYY-MM') ?? today.slice(0, 7)

  const [names, budgets, spending, counts] = await Promise.all([
    categoryNames(db),
    db.prepare('SELECT category_id, amount FROM budgets WHERE month = ?').bind(month).all<{ category_id: string; amount: number }>(),
    db.prepare(`SELECT category_id, SUM(amount - refund_amount) AS spent, SUM(refund_amount) AS refunds, COUNT(*) AS count
                FROM expenses WHERE date LIKE ? GROUP BY category_id`).bind(`${month}-%`)
      .all<{ category_id: string; spent: number; refunds: number; count: number }>(),
    db.prepare('SELECT COUNT(*) AS count FROM expenses WHERE date LIKE ?').bind(`${month}-%`).first<{ count: number }>()
  ])

  const budgetBy = new Map(budgets.results.map((row) => [row.category_id, row.amount]))
  const spentBy = new Map(spending.results.map((row) => [row.category_id, row]))
  const ids = new Set([...budgetBy.keys(), ...spentBy.keys()])

  const categories = [...ids].map((id) => {
    const budget = budgetBy.get(id) ?? 0
    const spent = spentBy.get(id)?.spent ?? 0
    return {
      category: names.get(id) ?? DELETED_CATEGORY,
      budget,
      spent,
      remaining: budget - spent,
      usage_rate_percent: rate(spent, budget),
      expense_count: spentBy.get(id)?.count ?? 0
    }
  }).sort((a, b) => b.spent - a.spent)

  const totalBudget = categories.reduce((sum, item) => sum + item.budget, 0)
  const totalSpent = categories.reduce((sum, item) => sum + item.spent, 0)
  const totalDays = daysInMonth(month)
  const isCurrent = month === today.slice(0, 7)

  return {
    month,
    is_current_month: isCurrent,
    days_in_month: totalDays,
    days_elapsed: isCurrent ? Number(today.slice(8, 10)) : month < today.slice(0, 7) ? totalDays : 0,
    total_budget: totalBudget,
    total_spent: totalSpent,
    total_remaining: totalBudget - totalSpent,
    usage_rate_percent: rate(totalSpent, totalBudget),
    total_refunds: spending.results.reduce((sum, row) => sum + row.refunds, 0),
    expense_count: counts?.count ?? 0,
    categories,
    note: '金額は円。spent は返金予定額を差し引いた実質負担額。予算は月ごとに設定され、未設定の月は0。'
  }
}

async function listExpenses(db: D1Database, args: Record<string, unknown>) {
  const from = optionalString(args, 'from', DATE, 'YYYY-MM-DD')
  const to = optionalString(args, 'to', DATE, 'YYYY-MM-DD')
  const category = optionalString(args, 'category')
  const paymentMethod = optionalString(args, 'payment_method')
  const keyword = optionalString(args, 'keyword')
  const limit = optionalInt(args, 'limit', 50, 1, 500)

  const where: string[] = []
  const binds: Array<string | number> = []
  if (from) { where.push('date >= ?'); binds.push(from) }
  if (to) { where.push('date <= ?'); binds.push(to) }
  if (category) { where.push('category_id = ?'); binds.push(await resolveCategoryId(db, category)) }
  if (paymentMethod) { where.push('payment_method = ?'); binds.push(paymentMethod) }
  if (keyword) {
    where.push("(IFNULL(place, '') LIKE ? ESCAPE '\\' OR memo LIKE ? ESCAPE '\\')")
    const pattern = `%${keyword.replace(/[\\%_]/g, (c) => `\\${c}`)}%`
    binds.push(pattern, pattern)
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : ''

  const [names, rows, totals] = await Promise.all([
    categoryNames(db),
    db.prepare(`SELECT * FROM expenses ${clause} ORDER BY date DESC, created_at DESC LIMIT ?`).bind(...binds, limit)
      .all<Record<string, string | number | null>>(),
    db.prepare(`SELECT COUNT(*) AS count, IFNULL(SUM(amount - refund_amount), 0) AS spent FROM expenses ${clause}`).bind(...binds)
      .first<{ count: number; spent: number }>()
  ])

  return {
    matched_count: totals?.count ?? 0,
    matched_total_spent: totals?.spent ?? 0,
    returned_count: rows.results.length,
    truncated: (totals?.count ?? 0) > rows.results.length,
    expenses: rows.results.map((row) => ({
      date: row.date,
      category: names.get(String(row.category_id)) ?? DELETED_CATEGORY,
      place: row.place,
      amount: row.amount,
      refund_amount: row.refund_amount,
      net_amount: Number(row.amount) - Number(row.refund_amount),
      payment_method: row.payment_method,
      memo: row.memo
    }))
  }
}

async function getMonthlyTrend(db: D1Database, args: Record<string, unknown>) {
  const endMonth = optionalString(args, 'end_month', MONTH, 'YYYY-MM') ?? tokyoToday().slice(0, 7)
  const count = optionalInt(args, 'months', 6, 1, 36)
  const startMonth = shiftMonth(endMonth, -(count - 1))

  const [names, spending, budgets] = await Promise.all([
    categoryNames(db),
    db.prepare(`SELECT substr(date, 1, 7) AS month, category_id, SUM(amount - refund_amount) AS spent
                FROM expenses WHERE date >= ? AND date <= ? GROUP BY month, category_id`)
      .bind(`${startMonth}-01`, `${endMonth}-31`)
      .all<{ month: string; category_id: string; spent: number }>(),
    db.prepare('SELECT month, SUM(amount) AS budget FROM budgets WHERE month >= ? AND month <= ? GROUP BY month')
      .bind(startMonth, endMonth)
      .all<{ month: string; budget: number }>()
  ])

  const budgetBy = new Map(budgets.results.map((row) => [row.month, row.budget]))
  const months = Array.from({ length: count }, (_, index) => {
    const month = shiftMonth(startMonth, index)
    const rows = spending.results.filter((row) => row.month === month)
    const byCategory: Record<string, number> = {}
    for (const row of rows) {
      const name = names.get(row.category_id) ?? DELETED_CATEGORY
      byCategory[name] = (byCategory[name] ?? 0) + row.spent
    }
    const totalSpent = rows.reduce((sum, row) => sum + row.spent, 0)
    const totalBudget = budgetBy.get(month) ?? 0
    return { month, total_spent: totalSpent, total_budget: totalBudget, usage_rate_percent: rate(totalSpent, totalBudget), by_category: byCategory }
  })

  return { start_month: startMonth, end_month: endMonth, months, note: '金額は円、返金予定額を差し引いた実質負担額。' }
}

const readOnly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }

export const TOOLS: Array<ToolDefinition & { annotations: typeof readOnly }> = [
  {
    name: 'get_overview',
    title: '家計簿の概要',
    description: '家計簿の全体像を返す。最終同期日時、今日の日付（日本時間）、カテゴリ一覧、支払い方法一覧、記録期間、予算が設定されている月。最初に呼ぶと他のツールの引数を決めやすい。',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: readOnly,
    run: (db) => getOverview(db)
  },
  {
    name: 'get_month_summary',
    title: '月の予算と支出',
    description: '指定した月の予算・支出・残り・消化率を、全体とカテゴリ別で返す。「今月あといくら使える？」「食費は予算オーバーしてる？」のような質問に使う。',
    inputSchema: {
      type: 'object',
      properties: { month: { type: 'string', description: '対象の月（YYYY-MM）。省略すると日本時間の今月。' } },
      additionalProperties: false
    },
    annotations: readOnly,
    run: getMonthSummary
  },
  {
    name: 'list_expenses',
    title: '支出の一覧',
    description: '条件に合う支出を新しい順に返す。期間・カテゴリ・支払い方法・キーワード（利用先とメモを部分一致）で絞り込める。該当件数と実質負担額の合計も返す。',
    inputSchema: {
      type: 'object',
      properties: {
        from: { type: 'string', description: '開始日（YYYY-MM-DD、この日を含む）' },
        to: { type: 'string', description: '終了日（YYYY-MM-DD、この日を含む）' },
        category: { type: 'string', description: 'カテゴリ名（get_overview で確認できる名前と完全一致）' },
        payment_method: { type: 'string', description: '支払い方法の名前（完全一致）' },
        keyword: { type: 'string', description: '利用先またはメモに含まれる文字列' },
        limit: { type: 'integer', description: '返す件数の上限（1〜500、既定50）', minimum: 1, maximum: 500 }
      },
      additionalProperties: false
    },
    annotations: readOnly,
    run: listExpenses
  },
  {
    name: 'get_monthly_trend',
    title: '月ごとの推移',
    description: '複数月の支出合計・予算合計・カテゴリ別支出を月ごとに返す。先月との比較や、増えているカテゴリを見つけるのに使う。',
    inputSchema: {
      type: 'object',
      properties: {
        months: { type: 'integer', description: '何か月分さかのぼるか（1〜36、既定6）', minimum: 1, maximum: 36 },
        end_month: { type: 'string', description: '最後の月（YYYY-MM）。省略すると日本時間の今月。' }
      },
      additionalProperties: false
    },
    annotations: readOnly,
    run: getMonthlyTrend
  }
]
