import type { BackupData, Budget, Category, Expense, PaymentMethod } from './types'

const BACKUP_FORMAT = 'yohaku-budget-backup'
const BACKUP_VERSION = 1
export const MAX_BACKUP_SIZE = 10 * 1024 * 1024

interface BackupEnvelope {
  format: typeof BACKUP_FORMAT
  version: typeof BACKUP_VERSION
  exportedAt: string
  data: BackupData
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isText(value: unknown, maxLength = 500): value is string {
  return typeof value === 'string' && value.length <= maxLength
}

function isAmount(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}

function isCategory(value: unknown): value is Category {
  return isObject(value) && isText(value.id, 200) && !!value.id && isText(value.name, 100) && !!value.name
}

function isPaymentMethod(value: unknown): value is PaymentMethod {
  return isObject(value) && isText(value.id, 200) && !!value.id && isText(value.name, 100) && !!value.name
}

function isBudget(value: unknown): value is Budget {
  return isObject(value)
    && isText(value.id, 300) && !!value.id
    && isText(value.month, 7) && /^\d{4}-\d{2}$/.test(value.month)
    && isText(value.categoryId, 200) && !!value.categoryId
    && isAmount(value.amount)
}

function isExpense(value: unknown): value is Expense {
  return isObject(value)
    && isText(value.id, 200) && !!value.id
    && isText(value.date, 10) && /^\d{4}-\d{2}-\d{2}$/.test(value.date)
    && isAmount(value.amount)
    && isText(value.categoryId, 200) && !!value.categoryId
    && (value.place === undefined || isText(value.place))
    && isText(value.paymentMethod, 100)
    && isText(value.memo)
    && isAmount(value.refundAmount)
    && value.refundAmount <= value.amount
    && isText(value.createdAt, 100)
}

export function createBackup(data: BackupData): string {
  const backup: BackupEnvelope = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    data
  }
  return JSON.stringify(backup, null, 2)
}

export function parseBackup(text: string): BackupData {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    throw new Error('バックアップファイルを読み取れません')
  }

  if (!isObject(value) || value.format !== BACKUP_FORMAT || value.version !== BACKUP_VERSION || !isObject(value.data)) {
    throw new Error('余白のバックアップファイルではありません')
  }

  const { expenses, categories, budgets, paymentMethods } = value.data
  if (!Array.isArray(expenses) || !expenses.every(isExpense)
    || !Array.isArray(categories) || !categories.every(isCategory)
    || !Array.isArray(budgets) || !budgets.every(isBudget)
    || !Array.isArray(paymentMethods) || !paymentMethods.every(isPaymentMethod)) {
    throw new Error('バックアップの内容が壊れているか、対応していない形式です')
  }

  return { expenses, categories, budgets, paymentMethods }
}

export async function readBackupFile(file: File): Promise<BackupData> {
  if (file.size > MAX_BACKUP_SIZE) throw new Error('バックアップファイルが大きすぎます')
  return parseBackup(await file.text())
}
