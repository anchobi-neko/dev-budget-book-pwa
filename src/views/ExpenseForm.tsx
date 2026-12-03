import { FormEvent, useMemo, useRef, useState } from 'react'
import { ArrowRight, CalendarDays, Calculator, Check, ChevronDown, CreditCard, RotateCcw } from 'lucide-react'
import type { Category, Expense, PaymentMethod } from '../types'
import {
  categoryColorMap,
  digitsOnly,
  formatDigits,
  localDateString,
  mostUsedPaymentMethod,
  placeSuggestions,
  relativeDateLabel,
  sortCategoriesByUsage,
  yen
} from '../utils'

interface ExpenseFormProps {
  categories: Category[]
  paymentMethods: PaymentMethod[]
  expenses: Expense[]
  onSave: (expense: Expense) => Promise<void>
}

export default function ExpenseForm({ categories, paymentMethods, expenses, onSave }: ExpenseFormProps) {
  const orderedCategories = useMemo(() => sortCategoriesByUsage(categories, expenses), [categories, expenses])
  const colors = useMemo(() => categoryColorMap(categories), [categories])
  const suggestions = useMemo(() => placeSuggestions(expenses), [expenses])

  const [amount, setAmount] = useState('')
  const [categoryId, setCategoryId] = useState(orderedCategories[0]?.id ?? '')
  const [categoryTouched, setCategoryTouched] = useState(false)
  const [date, setDate] = useState(localDateString())
  const [place, setPlace] = useState('')
  const [paymentMethod, setPaymentMethod] = useState(() => mostUsedPaymentMethod(expenses, paymentMethods))
  const [splitEnabled, setSplitEnabled] = useState(false)
  const [refundAmount, setRefundAmount] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const dateInput = useRef<HTMLInputElement>(null)

  const amountNumber = Number(amount) || 0
  const refundNumber = splitEnabled ? Number(refundAmount) || 0 : 0
  const net = amountNumber - refundNumber

  function handlePlaceChange(value: string) {
    setPlace(value)
    // 過去と同じ言葉を選んだら、そのときのカテゴリに合わせる（自分で選び直していなければ）
    const match = suggestions.find((item) => item.place === value.trim())
    if (match && !categoryTouched && categories.some((category) => category.id === match.categoryId)) {
      setCategoryId(match.categoryId)
    }
  }

  function openDatePicker() {
    try {
      dateInput.current?.showPicker?.()
    } catch {
      // showPicker に対応していないブラウザでは、入力欄のタップでそのまま開く
    }
  }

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
        memo: '',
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
      <h1 className="sr-only">支出を記録</h1>

      <form className="expense-form" onSubmit={handleSubmit}>
        <section className="form-card amount-card">
          <label htmlFor="amount">支払った金額</label>
          <div className="amount-input-wrap">
            <span>¥</span>
            <input
              id="amount"
              type="text"
              inputMode="numeric"
              pattern="[0-9,]*"
              placeholder="0"
              value={formatDigits(amount)}
              onChange={(event) => setAmount(digitsOnly(event.target.value))}
              autoComplete="off"
              autoFocus
            />
          </div>
        </section>

        <section className="form-card">
          <div className="category-picker" role="radiogroup" aria-label="カテゴリ">
            {orderedCategories.map((category) => (
              <button
                type="button"
                role="radio"
                aria-checked={categoryId === category.id}
                className={categoryId === category.id ? 'selected' : ''}
                key={category.id}
                onClick={() => {
                  setCategoryId(category.id)
                  setCategoryTouched(true)
                }}
              >
                <span className="color-dot" style={{ background: colors.get(category.id) }} />
                {category.name}
                {categoryId === category.id && <Check size={14} />}
              </button>
            ))}
          </div>
        </section>

        <section className="form-card entry-details">
          <label className="field">
            <span>何に使った？ <small>任意</small></span>
            <input
              type="text"
              value={place}
              onChange={(event) => handlePlaceChange(event.target.value)}
              placeholder={suggestions.length ? `例：${suggestions.slice(0, 3).map((item) => item.place).join('、')}` : '例：コンビニ、ランチ、美容院'}
              maxLength={80}
              list="place-suggestions"
              autoComplete="off"
            />
            <datalist id="place-suggestions">
              {suggestions.map((item) => <option value={item.place} key={item.place} />)}
            </datalist>
          </label>

          <div className="entry-meta">
            <label className="meta-chip" onClick={openDatePicker}>
              <CalendarDays size={16} />
              <span>{relativeDateLabel(date)}</span>
              <ChevronDown size={14} />
              <input
                ref={dateInput}
                type="date"
                value={date}
                onChange={(event) => setDate(event.target.value || localDateString())}
                aria-label="日付"
                required
              />
            </label>
            <label className="meta-chip">
              <CreditCard size={16} />
              <span>{paymentMethod || '支払い方法なし'}</span>
              <ChevronDown size={14} />
              <select value={paymentMethod} onChange={(event) => setPaymentMethod(event.target.value)} aria-label="支払い方法">
                <option value="">指定しない</option>
                {paymentMethods.map((method) => <option value={method.name} key={method.id}>{method.name}</option>)}
              </select>
            </label>
          </div>
        </section>

        <section className={`form-card split-card ${splitEnabled ? 'enabled' : ''}`}>
          <div className="split-heading">
            <div className="split-icon"><RotateCcw size={18} /></div>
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
                <div className="currency-field">
                  <span>¥</span>
                  <input
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9,]*"
                    placeholder="0"
                    value={formatDigits(refundAmount)}
                    onChange={(event) => setRefundAmount(digitsOnly(event.target.value))}
                    autoComplete="off"
                  />
                </div>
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

        <button className="primary-button large submit-expense" type="submit" disabled={saving}>
          {saving ? '保存しています…' : '記録する'} <ArrowRight size={18} />
        </button>
      </form>
    </div>
  )
}
