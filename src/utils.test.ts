import { describe, expect, it } from 'vitest'
import { expensesToCsv, netAmount } from './utils'

describe('budget calculations', () => {
  it('calculates the out-of-pocket amount after a refund', () => {
    expect(netAmount({ amount: 10_000, refundAmount: 6_000 })).toBe(4_000)
  })

  it('exports formula-like text as inert CSV content', () => {
    const csv = expensesToCsv([
      {
        id: '1', date: '2026-08-23', amount: 5000, categoryId: 'cat-social',
        place: '駅前酒場', paymentMethod: 'Olive', memo: '=SUM(A1:A2)', refundAmount: 3000, createdAt: '2026-08-23T00:00:00.000Z'
      }
    ], [{ id: 'cat-social', name: '交際費' }])
    expect(csv).toContain('"利用先"')
    expect(csv).toContain('"駅前酒場"')
    expect(csv).toContain("\"'=SUM(A1:A2)\"")
    expect(csv).toContain('"2000"')
  })
})
