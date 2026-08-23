import { describe, expect, it } from 'vitest'
import { createBackup, parseBackup } from './backup'
import type { BackupData } from './types'

const data: BackupData = {
  expenses: [{
    id: 'expense-1', date: '2026-08-23', amount: 1200, categoryId: 'cat-food', place: 'スーパー',
    paymentMethod: '現金', memo: '夕食', refundAmount: 0, createdAt: '2026-08-23T00:00:00.000Z'
  }],
  categories: [{ id: 'cat-food', name: '食費' }],
  budgets: [{ id: '2026-08_cat-food', month: '2026-08', categoryId: 'cat-food', amount: 40000 }],
  paymentMethods: [{ id: 'pay-cash', name: '現金' }]
}

describe('full backup', () => {
  it('round-trips all locally stored data', () => {
    expect(parseBackup(createBackup(data))).toEqual(data)
  })

  it('rejects unrelated JSON files', () => {
    expect(() => parseBackup('{"hello":"world"}')).toThrow('余白のバックアップファイルではありません')
  })
})
