import { describe, expect, it } from 'vitest'
import { categoryColorMap, digitsOnly, expensesToCsv, formatDigits, mostUsedPaymentMethod, netAmount, placeSuggestions, previousBudgetMonth, relativeDateLabel, sortCategoriesByUsage } from './utils'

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

describe('entry helpers', () => {
  const expense = (id: string, categoryId: string, place = '', paymentMethod = 'Olive', date = '2026-12-01') => ({
    id, date, amount: 500, categoryId, place, paymentMethod, memo: '', refundAmount: 0, createdAt: `${date}T00:00:00.000Z`
  })
  const categories = [{ id: 'a', name: '食費' }, { id: 'b', name: '交際費' }, { id: 'c', name: '交通費' }]

  it('orders categories by usage and keeps the original order on ties', () => {
    const expenses = [expense('1', 'c'), expense('2', 'c'), expense('3', 'a')]
    expect(sortCategoriesByUsage(categories, expenses).map((category) => category.id)).toEqual(['c', 'a', 'b'])
  })

  it('keeps category colors stable regardless of display order', () => {
    const colors = categoryColorMap(categories)
    expect(colors.get('c')).toBe(categoryColorMap(categories).get('c'))
    expect(colors.get('a')).not.toBe(colors.get('c'))
  })

  it('picks the most used payment method that still exists', () => {
    const methods = [{ id: '1', name: '現金' }, { id: '2', name: 'Olive' }]
    expect(mostUsedPaymentMethod([expense('1', 'a', '', 'Olive'), expense('2', 'a', '', '削除済み'), expense('3', 'a', '', '削除済み')], methods)).toBe('Olive')
    expect(mostUsedPaymentMethod([], methods)).toBe('現金')
  })

  it('suggests past entries by frequency with their latest category', () => {
    const expenses = [
      expense('1', 'a', 'サンマルク', 'Olive', '2026-11-01'),
      expense('2', 'b', 'サンマルク', 'Olive', '2026-12-01'),
      expense('3', 'a', '水')
    ]
    expect(placeSuggestions(expenses)).toEqual([{ place: 'サンマルク', categoryId: 'b' }, { place: '水', categoryId: 'a' }])
  })

  it('normalizes amount input and formats it with separators', () => {
    expect(digitsOnly('１２,３４0円')).toBe('12340')
    expect(digitsOnly('007')).toBe('7')
    expect(formatDigits('35000')).toBe('35,000')
    expect(formatDigits('')).toBe('')
  })

  it('finds the latest earlier month that has budgets', () => {
    const budgets = [
      { id: '1', month: '2026-09', categoryId: 'a', amount: 1 },
      { id: '2', month: '2026-10', categoryId: 'a', amount: 1 },
      { id: '3', month: '2027-01', categoryId: 'a', amount: 1 }
    ]
    expect(previousBudgetMonth(budgets, '2026-12')).toBe('2026-10')
    expect(previousBudgetMonth(budgets, '2026-09')).toBeNull()
  })

  it('labels today and yesterday', () => {
    expect(relativeDateLabel('2026-12-03', '2026-12-03')).toBe('今日')
    expect(relativeDateLabel('2026-12-02', '2026-12-03')).toBe('昨日')
    expect(relativeDateLabel('2026-11-30', '2026-12-03')).toBe('11月30日')
  })
})
