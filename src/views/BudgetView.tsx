import { FormEvent, useEffect, useMemo, useState } from 'react'
import { ArrowRight, Check, PiggyBank, Sparkles } from 'lucide-react'
import type { Budget, Category, Expense } from '../types'
import { categoryColors, currentMonth, formatMonth, netAmount, yen } from '../utils'

interface BudgetViewProps {
  categories: Category[]
  budgets: Budget[]
  expenses: Expense[]
  onSave: (month: string, values: Record<string, number>) => Promise<void>
}

export default function BudgetView({ categories, budgets, expenses, onSave }: BudgetViewProps) {
  const [month, setMonth] = useState(currentMonth())
  const [values, setValues] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    const monthValues: Record<string, string> = {}
    categories.forEach((category) => {
      const budget = budgets.find((item) => item.month === month && item.categoryId === category.id)
      monthValues[category.id] = budget?.amount ? String(budget.amount) : ''
    })
    setValues(monthValues)
  }, [month, budgets, categories])

  const spentByCategory = useMemo(() => {
    const totals: Record<string, number> = {}
    expenses.filter((expense) => expense.date.startsWith(month)).forEach((expense) => {
      totals[expense.categoryId] = (totals[expense.categoryId] || 0) + netAmount(expense)
    })
    return totals
  }, [expenses, month])

  const total = Object.values(values).reduce((sum, value) => sum + (Number(value) || 0), 0)
  const totalSpent = Object.values(spentByCategory).reduce((sum, value) => sum + value, 0)

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    setSaving(true)
    try {
      await onSave(month, Object.fromEntries(Object.entries(values).map(([id, value]) => [id, Number(value) || 0])))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="page budget-page">
      <header className="page-header budget-header">
        <div>
          <span className="eyebrow">MONTHLY PLAN</span>
          <h1>予算を整える</h1>
          <p>カテゴリごとに、今月使う金額を決めましょう。</p>
        </div>
        <label className="month-picker">
          <span>設定する月</span>
          <input type="month" value={month} onChange={(event) => setMonth(event.target.value)} />
        </label>
      </header>

      <section className="budget-overview">
        <div className="budget-overview-icon"><PiggyBank size={25} /></div>
        <div><span>{formatMonth(month)}の予算合計</span><strong>{yen(total)}</strong></div>
        <div className="budget-overview-side"><span>すでに使った金額</span><strong>{yen(totalSpent)}</strong></div>
      </section>

      <form onSubmit={handleSubmit}>
        <section className="content-card budget-list-card">
          <div className="section-heading">
            <div><span className="eyebrow">CATEGORY LIMITS</span><h2>カテゴリ別予算</h2></div>
            <span className="autosave-note"><Sparkles size={15} /> 未設定は ¥0</span>
          </div>

          <div className="budget-input-list">
            {categories.map((category, index) => {
              const budgetAmount = Number(values[category.id]) || 0
              const spent = spentByCategory[category.id] || 0
              const rate = budgetAmount ? Math.round(spent / budgetAmount * 100) : 0
              return (
                <label className="budget-input-row" key={category.id}>
                  <span className="budget-category">
                    <i className="color-dot" style={{ background: categoryColors[index % categoryColors.length] }} />
                    <span><strong>{category.name}</strong><small>{spent ? `${yen(spent)} 使用済み${budgetAmount ? ` · ${rate}%` : ''}` : 'まだ支出はありません'}</small></span>
                  </span>
                  <span className="budget-currency-input"><i>¥</i><input type="number" inputMode="numeric" min="0" step="100" placeholder="0" value={values[category.id] ?? ''} onChange={(event) => setValues((current) => ({ ...current, [category.id]: event.target.value }))} /></span>
                </label>
              )
            })}
          </div>
        </section>

        <div className="sticky-save">
          <div><span>月間予算</span><strong>{yen(total)}</strong></div>
          <button className="primary-button" type="submit" disabled={saving}>
            {saving ? '保存しています…' : <><Check size={18} /> 予算を保存 <ArrowRight size={17} /></>}
          </button>
        </div>
      </form>
    </div>
  )
}
