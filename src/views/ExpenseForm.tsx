import { FormEvent, useMemo, useState } from 'react'
import { ArrowRight, Calculator, Check, ReceiptText, RotateCcw } from 'lucide-react'
import type { Category, Expense, PaymentMethod } from '../types'
import { categoryColors, localDateString, yen } from '../utils'

interface ExpenseFormProps {
  categories: Category[]
  paymentMethods: PaymentMethod[]
  onSave: (expense: Expense) => Promise<void>
}

export default function ExpenseForm({ categories, paymentMethods, onSave }: ExpenseFormProps) {
  const [amount, setAmount] = useState('')
  const [categoryId, setCategoryId] = useState(categories[0]?.id ?? '')
  const [date, setDate] = useState(localDateString())
  const [place, setPlace] = useState('')
  const [memo, setMemo] = useState('')
  const [paymentMethod, setPaymentMethod] = useState(paymentMethods[0]?.name ?? '')
  const [splitEnabled, setSplitEnabled] = useState(false)
  const [refundAmount, setRefundAmount] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const amountNumber = Number(amount) || 0
  const refundNumber = splitEnabled ? Number(refundAmount) || 0 : 0
  const net = amountNumber - refundNumber
  const selectedCategory = useMemo(() => categories.find((category) => category.id === categoryId), [categories, categoryId])

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    setError('')
    if (amountNumber <= 0) return setError('金額を入力してください')
    if (!categoryId) return setError('カテゴリを選んでください')
    if (!date) return setError('日付を選んでください')
    if (refundNumber < 0 || refundNumber > amountNumber) return setError('返金予定額は支払額以下で入力してください')

    setSaving(true)
    try {
      await onSave({
        id: crypto.randomUUID(),
        date,
        amount: Math.round(amountNumber),
        categoryId,
        place: place.trim(),
        paymentMethod,
        memo: memo.trim(),
        refundAmount: Math.round(refundNumber),
        createdAt: new Date().toISOString()
      })
    } catch {
      setError('保存できませんでした。もう一度お試しください')
      setSaving(false)
    }
  }

  return (
    <div className="page form-page">
      <header className="page-header">
        <div>
          <span className="eyebrow">QUICK ENTRY</span>
          <h1>支出を記録</h1>
          <p>使ったその場で、30秒以内に。</p>
        </div>
      </header>

      <form className="expense-form" onSubmit={handleSubmit}>
        <section className="form-card amount-card">
          <label htmlFor="amount">支払った金額</label>
          <div className="amount-input-wrap">
            <span>¥</span>
            <input
              id="amount"
              type="number"
              inputMode="numeric"
              min="1"
              step="1"
              placeholder="0"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              autoFocus
            />
          </div>
        </section>

        <section className="form-card">
          <div className="field-heading"><span>カテゴリ</span><small>必須</small></div>
          <div className="category-picker" role="radiogroup" aria-label="カテゴリ">
            {categories.map((category, index) => (
              <button
                type="button"
                role="radio"
                aria-checked={categoryId === category.id}
                className={categoryId === category.id ? 'selected' : ''}
                key={category.id}
                onClick={() => setCategoryId(category.id)}
              >
                <span className="color-dot" style={{ background: categoryColors[index % categoryColors.length] }} />
                {category.name}
                {categoryId === category.id && <Check size={14} />}
              </button>
            ))}
          </div>
        </section>

        <section className="form-card form-grid">
          <label className="field full-field">
            <span>どこで使った？ <small>任意</small></span>
            <input type="text" value={place} onChange={(event) => setPlace(event.target.value)} placeholder="例：成城石井、Amazon、新宿店" maxLength={80} autoComplete="organization" />
          </label>
          <label className="field">
            <span>日付</span>
            <span className="date-input-shell">
              <input type="date" value={date} onChange={(event) => setDate(event.target.value)} required />
            </span>
          </label>
          <label className="field">
            <span>支払い方法</span>
            <select value={paymentMethod} onChange={(event) => setPaymentMethod(event.target.value)}>
              <option value="">指定しない</option>
              {paymentMethods.map((method) => <option value={method.name} key={method.id}>{method.name}</option>)}
            </select>
          </label>
          <label className="field full-field">
            <span>メモ <small>任意</small></span>
            <input type="text" value={memo} onChange={(event) => setMemo(event.target.value)} placeholder="例：友人との夕食、日用品の買い足し" maxLength={80} />
          </label>
        </section>

        <section className={`form-card split-card ${splitEnabled ? 'enabled' : ''}`}>
          <div className="split-heading">
            <div className="split-icon"><RotateCcw size={19} /></div>
            <div><strong>割り勘・立替</strong><span>返金予定を差し引いて管理します</span></div>
            <label className="switch">
              <input type="checkbox" checked={splitEnabled} onChange={(event) => setSplitEnabled(event.target.checked)} />
              <span />
              <i className="sr-only">割り勘を設定</i>
            </label>
          </div>
          {splitEnabled && (
            <div className="split-body">
              <label className="field">
                <span>返金予定額</span>
                <div className="currency-field"><span>¥</span><input type="number" inputMode="numeric" min="0" max={amountNumber || undefined} step="1" placeholder="0" value={refundAmount} onChange={(event) => setRefundAmount(event.target.value)} /></div>
              </label>
              <div className="net-preview">
                <Calculator size={18} />
                <span>あなたの実質負担</span>
                <strong className={net < 0 ? 'negative' : ''}>{yen(Math.max(net, 0))}</strong>
              </div>
            </div>
          )}
        </section>

        {error && <p className="form-error" role="alert">{error}</p>}

        <div className="form-submit-area">
          <div className="submit-summary">
            <ReceiptText size={20} />
            <div><span>{selectedCategory?.name || 'カテゴリ未選択'}の実質支出</span><strong>{yen(Math.max(net, 0))}</strong></div>
          </div>
          <button className="primary-button large" type="submit" disabled={saving}>
            {saving ? '保存しています…' : 'この内容で記録'} <ArrowRight size={18} />
          </button>
        </div>
      </form>
    </div>
  )
}
