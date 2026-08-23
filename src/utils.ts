import type { Category, Expense } from './types'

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
