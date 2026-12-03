import type { Budget, Category, Expense, PaymentMethod } from './types'

export const categoryColors = ['#e7694e', '#db9d42', '#6c9684', '#527b91', '#8574a8', '#b77882', '#82a7aa', '#b59a65', '#637966', '#8b8e91']

export function localDateString(date = new Date()): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function currentMonth(date = new Date()): string {
  return localDateString(date).slice(0, 7)
}

export function yen(amount: number): string {
  return new Intl.NumberFormat('ja-JP', { style: 'currency', currency: 'JPY', maximumFractionDigits: 0 }).format(amount)
}

export function formatMonth(month: string): string {
  const [year, monthNumber] = month.split('-').map(Number)
  return `${year}年${monthNumber}月`
}

export function formatDate(date: string): string {
  const [, month, day] = date.split('-')
  return `${Number(month)}月${Number(day)}日`
}

export function netAmount(expense: Pick<Expense, 'amount' | 'refundAmount'>): number {
  return expense.amount - expense.refundAmount
}

function escapeCsvCell(value: string | number): string {
  let text = String(value)
  if (/^[=+\-@]/.test(text)) text = `'${text}`
  return `"${text.replaceAll('"', '""')}"`
}

export function expensesToCsv(expenses: Expense[], categories: Category[]): string {
  const names = new Map(categories.map((category) => [category.id, category.name]))
  const headers = ['日付', '金額', 'カテゴリ', '利用先', '支払い方法', 'メモ', '支払額', '返金額', '実質負担額']
  const rows = expenses
    .slice()
    .sort((a, b) => b.date.localeCompare(a.date))
    .map((expense) => [
      expense.date,
      expense.amount,
      names.get(expense.categoryId) ?? '削除済みカテゴリ',
      expense.place ?? '',
      expense.paymentMethod,
      expense.memo,
      expense.amount,
      expense.refundAmount,
      netAmount(expense)
    ])
  return [headers, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\r\n')
}

/** 色はカテゴリの並び順が変わってもずれないよう、設定画面と同じ基準の並びで決める */
export function categoryColorMap(categories: Category[]): Map<string, string> {
  return new Map(categories.map((category, index) => [category.id, categoryColors[index % categoryColors.length]]))
}

/** よく使うカテゴリが先に来るよう並べる（同数なら元の並び） */
export function sortCategoriesByUsage(categories: Category[], expenses: Expense[]): Category[] {
  const counts = new Map<string, number>()
  expenses.forEach((expense) => counts.set(expense.categoryId, (counts.get(expense.categoryId) ?? 0) + 1))
  return categories
    .map((category, index) => ({ category, index, count: counts.get(category.id) ?? 0 }))
    .sort((a, b) => b.count - a.count || a.index - b.index)
    .map((item) => item.category)
}

export function mostUsedPaymentMethod(expenses: Expense[], methods: PaymentMethod[]): string {
  const names = new Set(methods.map((method) => method.name))
  const counts = new Map<string, number>()
  expenses.forEach((expense) => {
    if (names.has(expense.paymentMethod)) counts.set(expense.paymentMethod, (counts.get(expense.paymentMethod) ?? 0) + 1)
  })
  const [top] = [...counts.entries()].sort((a, b) => b[1] - a[1])
  return top?.[0] ?? methods[0]?.name ?? ''
}

export interface PlaceSuggestion {
  place: string
  categoryId: string
}

/** 過去に入力した「何に使った？」を回数順に。カテゴリは直近にその言葉で使ったもの */
export function placeSuggestions(expenses: Expense[], limit = 30): PlaceSuggestion[] {
  const stats = new Map<string, { count: number; latest: string; categoryId: string }>()
  expenses.forEach((expense) => {
    const place = expense.place?.trim()
    if (!place) return
    const key = `${expense.date}${expense.createdAt}`
    const current = stats.get(place)
    if (!current) stats.set(place, { count: 1, latest: key, categoryId: expense.categoryId })
    else {
      current.count += 1
      if (key > current.latest) Object.assign(current, { latest: key, categoryId: expense.categoryId })
    }
  })
  return [...stats.entries()]
    .sort((a, b) => b[1].count - a[1].count || b[1].latest.localeCompare(a[1].latest))
    .slice(0, limit)
    .map(([place, stat]) => ({ place, categoryId: stat.categoryId }))
}

/** 入力欄の値から数字だけを取り出す（全角数字も受け付ける） */
export function digitsOnly(value: string): string {
  return value
    .replace(/[０-９]/g, (char) => String.fromCharCode(char.charCodeAt(0) - 0xfee0))
    .replace(/\D/g, '')
    .replace(/^0+(?=\d)/, '')
    .slice(0, 9)
}

/** 入力欄に表示する3桁区切り */
export function formatDigits(value: string): string {
  return value ? Number(value).toLocaleString('ja-JP') : ''
}

/** 指定した月より前で、予算が設定されている一番新しい月 */
export function previousBudgetMonth(budgets: Budget[], month: string): string | null {
  return budgets.reduce<string | null>((latest, budget) =>
    budget.month < month && (!latest || budget.month > latest) ? budget.month : latest, null)
}

export function relativeDateLabel(date: string, today = localDateString()): string {
  if (date === today) return '今日'
  const yesterday = new Date(`${today}T00:00:00`)
  yesterday.setDate(yesterday.getDate() - 1)
  if (date === localDateString(yesterday)) return '昨日'
  return formatDate(date)
}
