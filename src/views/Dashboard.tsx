import { useMemo, useState } from 'react'
import { ArrowRight, ChevronDown, Plus, Trash2, TrendingDown, WalletCards } from 'lucide-react'
import type { Budget, Category, Expense, ViewName } from '../types'
import { categoryColorMap, currentMonth, formatDate, formatMonth, netAmount, yen } from '../utils'

interface DashboardProps {
  expenses: Expense[]
  categories: Category[]
  budgets: Budget[]
  onNavigate: (view: ViewName) => void
  onDeleteExpense: (id: string) => Promise<void>
}

export default function Dashboard({ expenses, categories, budgets, onNavigate, onDeleteExpense }: DashboardProps) {
  const [month, setMonth] = useState(currentMonth())
  const [showUnused, setShowUnused] = useState(false)
  const colors = useMemo(() => categoryColorMap(categories), [categories])
  const monthExpenses = useMemo(() => expenses.filter((expense) => expense.date.startsWith(month)), [expenses, month])
  const monthBudgets = useMemo(() => budgets.filter((budget) => budget.month === month), [budgets, month])
  const totalBudget = monthBudgets.reduce((sum, budget) => sum + budget.amount, 0)
  const totalSpent = monthExpenses.reduce((sum, expense) => sum + netAmount(expense), 0)
  const remaining = totalBudget - totalSpent
  const rate = totalBudget > 0 ? Math.round((totalSpent / totalBudget) * 100) : 0
  const ringRate = Math.min(rate, 100)
  const categoryName = new Map(categories.map((category) => [category.id, category.name]))

  const categoryStats = categories.map((category) => {
    const budget = monthBudgets.find((item) => item.categoryId === category.id)?.amount ?? 0
    const spent = monthExpenses
      .filter((expense) => expense.categoryId === category.id)
      .reduce((sum, expense) => sum + netAmount(expense), 0)
    return { category, budget, spent, remaining: budget - spent, rate: budget > 0 ? Math.round((spent / budget) * 100) : 0, color: colors.get(category.id) }
  }).filter((item) => item.budget > 0 || item.spent > 0)

  // 使ったカテゴリを金額の大きい順に。予算だけあってまだ使っていないカテゴリは畳んでおく
  const usedStats = categoryStats.filter((item) => item.spent > 0).sort((a, b) => b.spent - a.spent)
  const unusedStats = categoryStats.filter((item) => item.spent === 0)
  const visibleStats = showUnused ? [...usedStats, ...unusedStats] : usedStats

  const recentExpenses = monthExpenses.slice().sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)).slice(0, 6)

  async function confirmDelete(expense: Expense) {
    const label = expense.place || expense.memo || categoryName.get(expense.categoryId) || 'この支出'
    if (window.confirm(`「${label}」を削除しますか？`)) await onDeleteExpense(expense.id)
  }

  return (
    <div className="page dashboard-page">
      <header className="page-header dashboard-header">
        <div>
          <span className="eyebrow">MONTHLY OVERVIEW</span>
          <h1>今月の余白</h1>
        </div>
        <label className="month-picker compact-picker">
          <span className="sr-only">表示する月</span>
          <input type="month" value={month} onChange={(event) => setMonth(event.target.value)} />
        </label>
      </header>

      <section className="summary-card">
        <div className="summary-copy">
          <span className="summary-label">{formatMonth(month)}、あと使える金額</span>
          <strong className={remaining < 0 ? 'negative' : ''}>{yen(remaining)}</strong>
          <p>{totalBudget ? `予算 ${yen(totalBudget)} のうち ${yen(totalSpent)} を使いました` : '予算を設定すると、残りの金額がここに表示されます'}</p>
          {!totalBudget && (
            <button className="text-link inverse" onClick={() => onNavigate('budget')}>
              今月の予算を設定する <ArrowRight size={17} />
            </button>
          )}
        </div>
        <div className="progress-ring" style={{ '--progress': `${ringRate * 3.6}deg` } as React.CSSProperties} aria-label={`予算消化率 ${rate}%`}>
          <div><strong>{rate}%</strong><span>消化</span></div>
        </div>
      </section>

      <div className="dashboard-grid">
        <section className="content-card category-section">
          <div className="section-heading">
            <div><span className="eyebrow">BY CATEGORY</span><h2>カテゴリ別の予算</h2></div>
            <button className="icon-text-button" onClick={() => onNavigate('budget')}>予算を編集 <ArrowRight size={16} /></button>
          </div>

          {categoryStats.length ? (
            <div className="category-list">
              {!usedStats.length && <p className="category-note">今月はまだ使っていません</p>}
              {visibleStats.map((item) => (
                <article className="category-row" key={item.category.id}>
                  <div className="category-row-top">
                    <div className="category-title"><span className="color-dot" style={{ background: item.color }} />{item.category.name}</div>
                    <div className="category-amount"><strong>{yen(item.spent)}</strong><span> / {yen(item.budget)}</span></div>
                  </div>
                  <div className="slim-progress"><span style={{ width: `${Math.min(item.rate, 100)}%`, background: item.rate > 100 ? '#c84c42' : item.color }} /></div>
                  <div className="category-caption">
                    <span>{item.budget ? `${item.rate}%` : '予算未設定'}</span>
                    <span className={item.remaining < 0 ? 'negative' : ''}>{item.budget ? `残り ${yen(item.remaining)}` : ''}</span>
                  </div>
                </article>
              ))}
              {unusedStats.length > 0 && (
                <button className="show-unused" onClick={() => setShowUnused((value) => !value)} aria-expanded={showUnused}>
                  {showUnused ? 'まだ使っていないカテゴリを隠す' : `まだ使っていないカテゴリ（${unusedStats.length}）`}
                  <ChevronDown size={15} />
                </button>
              )}
            </div>
          ) : (
            <div className="empty-state compact-empty">
              <WalletCards size={28} strokeWidth={1.5} />
              <h3>まだ数字がありません</h3>
              <p>予算を決めるか、最初の支出を記録しましょう。</p>
              <button className="secondary-button" onClick={() => onNavigate('budget')}>予算を設定</button>
            </div>
          )}
        </section>

        <section className="content-card recent-section">
          <div className="section-heading">
            <div><span className="eyebrow">RECENT</span><h2>最近の支出</h2></div>
          </div>

          {recentExpenses.length ? (
            <div className="expense-list">
              {recentExpenses.map((expense) => (
                <article className="expense-row" key={expense.id}>
                  <div className="expense-icon"><TrendingDown size={18} /></div>
                  <div className="expense-copy">
                    <strong>{expense.place || expense.memo || categoryName.get(expense.categoryId) || '支出'}</strong>
                    <span>{formatDate(expense.date)} · {categoryName.get(expense.categoryId) || '削除済み'}{expense.place && expense.memo ? ` · ${expense.memo}` : ''}{expense.paymentMethod ? ` · ${expense.paymentMethod}` : ''}</span>
                  </div>
                  <div className="expense-value">
                    <strong>-{yen(netAmount(expense))}</strong>
                    {expense.refundAmount > 0 && <span>返金 {yen(expense.refundAmount)}</span>}
                  </div>
                  <button className="delete-icon" onClick={() => confirmDelete(expense)} aria-label={`${expense.place || expense.memo || '支出'}を削除`}><Trash2 size={16} /></button>
                </article>
              ))}
            </div>
          ) : (
            <div className="empty-state compact-empty">
              <TrendingDown size={28} strokeWidth={1.5} />
              <h3>支出はまだありません</h3>
              <p>入力は30秒ほどで完了します。</p>
              <button className="primary-button small" onClick={() => onNavigate('expense')}><Plus size={17} /> 支出を記録</button>
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
