import { useCallback, useEffect, useRef, useState } from 'react'
import { BarChart3, CircleDollarSign, Plus, SlidersHorizontal } from 'lucide-react'
import { budgetDb, DEFAULT_CATEGORIES } from './db'
import type { BackupData, Budget, Category, Expense, PaymentMethod, ViewName } from './types'
import { createBackup, readBackupFile } from './backup'
import { currentMonth, expensesToCsv, formatMonth, previousBudgetMonth } from './utils'
import { fetchSnapshot, loadLastSyncedAt, loadSyncSettings, pushSnapshot, saveSyncSettings, type SyncSettings, type SyncStatus } from './sync'
import Dashboard from './views/Dashboard'
import ExpenseForm from './views/ExpenseForm'
import BudgetView from './views/BudgetView'
import SettingsView from './views/SettingsView'

const navItems: Array<{ id: ViewName; label: string; icon: typeof BarChart3 }> = [
  { id: 'dashboard', label: 'ホーム', icon: BarChart3 },
  { id: 'expense', label: '支出入力', icon: Plus },
  { id: 'budget', label: '予算', icon: CircleDollarSign },
  { id: 'settings', label: '設定', icon: SlidersHorizontal }
]

function sortCategories(categories: Category[]) {
  const defaultOrder = new Map(DEFAULT_CATEGORIES.map((category, index) => [category.id, index]))
  return categories.slice().sort((a, b) => {
    const aOrder = defaultOrder.get(a.id) ?? 999
    const bOrder = defaultOrder.get(b.id) ?? 999
    return aOrder === bOrder ? a.name.localeCompare(b.name, 'ja') : aOrder - bOrder
  })
}

export default function App() {
  const [view, setView] = useState<ViewName>('dashboard')
  const [expenses, setExpenses] = useState<Expense[]>([])
  const [categories, setCategories] = useState<Category[]>([])
  const [budgets, setBudgets] = useState<Budget[]>([])
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethod[]>([])
  const [loading, setLoading] = useState(true)
  const [toast, setToast] = useState('')
  const [syncSettings, setSyncSettings] = useState<SyncSettings | null>(loadSyncSettings)
  const [syncStatus, setSyncStatus] = useState<SyncStatus>(() => {
    const at = loadLastSyncedAt()
    return syncSettings && at ? { kind: 'ok', at } : { kind: 'off' }
  })
  const latestData = useRef<BackupData>({ expenses: [], categories: [], budgets: [], paymentMethods: [] })
  latestData.current = { expenses, categories, budgets, paymentMethods }
  const syncRunning = useRef(false)
  const syncPending = useRef(false)

  const runSync = useCallback(async (): Promise<SyncStatus | null> => {
    if (!syncSettings) return null
    if (!navigator.onLine) {
      setSyncStatus({ kind: 'offline' })
      return null
    }
    if (syncRunning.current) {
      syncPending.current = true
      return null
    }
    syncRunning.current = true
    setSyncStatus({ kind: 'syncing' })
    let result: SyncStatus
    try {
      result = await pushSnapshot(syncSettings, latestData.current)
    } catch (error) {
      result = { kind: 'error', message: error instanceof Error ? error.message : '同期に失敗しました' }
    } finally {
      syncRunning.current = false
    }
    setSyncStatus(result)
    if (syncPending.current) {
      syncPending.current = false
      void runSync()
    }
    return result
  }, [syncSettings])

  // データが変わるたびに、少し待ってからクラウドの写しを更新する
  useEffect(() => {
    if (loading || !syncSettings) return
    const timer = window.setTimeout(() => void runSync(), 1500)
    return () => window.clearTimeout(timer)
  }, [loading, syncSettings, expenses, categories, budgets, paymentMethods, runSync])

  // オフライン中の変更は、通信が戻ったときに送る
  useEffect(() => {
    if (!syncSettings) return
    const onOnline = () => void runSync()
    window.addEventListener('online', onOnline)
    return () => window.removeEventListener('online', onOnline)
  }, [syncSettings, runSync])

  useEffect(() => {
    navigator.storage?.persist?.().catch(() => false)
    Promise.all([
      budgetDb.getExpenses(),
      budgetDb.getCategories(),
      budgetDb.getBudgets(),
      budgetDb.getPaymentMethods()
    ]).then(async ([expenseData, categoryData, budgetData, paymentData]) => {
      setExpenses(expenseData)
      setCategories(sortCategories(categoryData))
      setBudgets(await carryOverBudgets(budgetData, categoryData))
      setPaymentMethods(paymentData.sort((a, b) => a.name.localeCompare(b.name, 'ja')))
    }).catch(() => {
      showToast('データを読み込めませんでした')
    }).finally(() => setLoading(false))
  }, [])

  // 新しい月に予算がまだなければ、直近の月の予算をそのまま引き継ぐ（月初に打ち直さなくて済むように）
  async function carryOverBudgets(budgetData: Budget[], categoryData: Category[]): Promise<Budget[]> {
    const month = currentMonth()
    if (budgetData.some((budget) => budget.month === month)) return budgetData
    const source = previousBudgetMonth(budgetData, month)
    if (!source) return budgetData
    const categoryIds = new Set(categoryData.map((category) => category.id))
    const carried = budgetData
      .filter((budget) => budget.month === source && categoryIds.has(budget.categoryId) && budget.amount > 0)
      .map((budget) => ({ ...budget, id: `${month}_${budget.categoryId}`, month }))
    if (!carried.length) return budgetData
    try {
      await Promise.all(carried.map((budget) => budgetDb.saveBudget(budget)))
    } catch {
      return budgetData
    }
    showToast(`${formatMonth(source)}の予算を${formatMonth(month)}に引き継ぎました`)
    return [...budgetData, ...carried]
  }

  function showToast(message: string) {
    setToast(message)
    window.setTimeout(() => setToast(''), 2800)
  }

  async function addExpense(expense: Expense) {
    await budgetDb.saveExpense(expense)
    setExpenses((current) => [...current, expense])
    showToast('支出を記録しました')
    setView('dashboard')
  }

  async function deleteExpense(id: string) {
    await budgetDb.deleteExpense(id)
    setExpenses((current) => current.filter((expense) => expense.id !== id))
    showToast('支出を削除しました')
  }

  async function saveBudgets(month: string, values: Record<string, number>) {
    const records = categories.map((category) => ({
      id: `${month}_${category.id}`,
      month,
      categoryId: category.id,
      amount: Math.max(0, Math.round(values[category.id] || 0))
    }))

    await Promise.all(records.map((record) => record.amount > 0
      ? budgetDb.saveBudget(record)
      : budgetDb.deleteBudget(record.id)))

    setBudgets((current) => [
      ...current.filter((budget) => budget.month !== month),
      ...records.filter((record) => record.amount > 0)
    ])
    showToast(`${month.replace('-', '年')}月の予算を保存しました`)
  }

  async function addCategory(name: string) {
    const category = { id: `cat-${crypto.randomUUID()}`, name: name.trim() }
    await budgetDb.saveCategory(category)
    setCategories((current) => sortCategories([...current, category]))
    showToast('カテゴリを追加しました')
  }

  async function renameCategory(id: string, name: string) {
    const category = { id, name: name.trim() }
    await budgetDb.saveCategory(category)
    setCategories((current) => sortCategories(current.map((item) => item.id === id ? category : item)))
    showToast('カテゴリ名を更新しました')
  }

  async function deleteCategory(id: string) {
    if (expenses.some((expense) => expense.categoryId === id) || budgets.some((budget) => budget.categoryId === id)) {
      showToast('支出または予算で使用中のカテゴリです')
      return false
    }
    await budgetDb.deleteCategory(id)
    setCategories((current) => current.filter((category) => category.id !== id))
    showToast('カテゴリを削除しました')
    return true
  }

  async function addPaymentMethod(name: string) {
    const method = { id: `pay-${crypto.randomUUID()}`, name: name.trim() }
    await budgetDb.savePaymentMethod(method)
    setPaymentMethods((current) => [...current, method].sort((a, b) => a.name.localeCompare(b.name, 'ja')))
    showToast('支払い方法を追加しました')
  }

  async function renamePaymentMethod(id: string, name: string) {
    const method = { id, name: name.trim() }
    await budgetDb.savePaymentMethod(method)
    setPaymentMethods((current) => current.map((item) => item.id === id ? method : item).sort((a, b) => a.name.localeCompare(b.name, 'ja')))
    showToast('支払い方法を更新しました')
  }

  async function deletePaymentMethod(id: string) {
    await budgetDb.deletePaymentMethod(id)
    setPaymentMethods((current) => current.filter((method) => method.id !== id))
    showToast('支払い方法を削除しました')
    return true
  }

  function exportCsv() {
    if (!expenses.length) {
      showToast('出力できる支出データがありません')
      return
    }
    const blob = new Blob([`\uFEFF${expensesToCsv(expenses, categories)}`], { type: 'text/csv;charset=utf-8' })
    downloadFile(blob, `yohaku-expenses-${new Date().toISOString().slice(0, 10)}.csv`)
    showToast('CSVを書き出しました')
  }

  function downloadFile(blob: Blob, filename: string) {
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = filename
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  async function exportBackup() {
    const filename = `yohaku-backup-${new Date().toISOString().slice(0, 10)}.json`
    const file = new File([
      createBackup({ expenses, categories, budgets, paymentMethods })
    ], filename, { type: 'application/json' })

    if (navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({
          files: [file],
          title: '余白のバックアップ',
          text: '支出・予算・カテゴリ・支払い方法のバックアップです。'
        })
        showToast('バックアップを保存しました')
        return
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return
      }
    }

    downloadFile(file, filename)
    showToast('バックアップを書き出しました')
  }

  function applyAllData(data: BackupData) {
    setExpenses(data.expenses)
    setCategories(sortCategories(data.categories))
    setBudgets(data.budgets)
    setPaymentMethods(data.paymentMethods.slice().sort((a, b) => a.name.localeCompare(b.name, 'ja')))
  }

  async function importBackup(file: File) {
    try {
      const data = await readBackupFile(file)
      await budgetDb.replaceAllData(data)
      applyAllData(data)
      showToast('バックアップから復元しました')
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'バックアップを復元できませんでした')
      throw error
    }
  }

  async function connectSync(settings: SyncSettings) {
    const result = await pushSnapshot(settings, latestData.current)
    if (result.kind === 'error' && !result.refusedEmpty) throw new Error(result.message)
    saveSyncSettings(settings)
    setSyncSettings(settings)
    setSyncStatus(result)
    showToast(result.kind === 'error' ? result.message : 'Claude連携をオンにしました')
  }

  function disconnectSync() {
    saveSyncSettings(null)
    setSyncSettings(null)
    setSyncStatus({ kind: 'off' })
    showToast('Claude連携をオフにしました')
  }

  async function syncNow() {
    const result = await runSync()
    if (result?.kind === 'ok') showToast('クラウドの写しを更新しました')
  }

  async function restoreFromCloud() {
    if (!syncSettings) return
    try {
      const data = await fetchSnapshot(syncSettings)
      await budgetDb.replaceAllData(data)
      applyAllData(data)
      showToast('クラウドから復元しました')
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'クラウドから復元できませんでした')
    }
  }

  if (loading) {
    return (
      <div className="loading-screen">
        <div className="brand-mark">余</div>
        <p>家計をひらいています</p>
      </div>
    )
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <button className="brand" onClick={() => setView('dashboard')} aria-label="ホームへ">
          <span className="brand-mark">余</span>
          <span><strong>余白</strong><small>BUDGET NOTE</small></span>
        </button>
        <nav aria-label="メインメニュー">
          {navItems.map((item) => {
            const Icon = item.icon
            return (
              <button key={item.id} className={view === item.id ? 'active' : ''} onClick={() => setView(item.id)}>
                <Icon size={20} strokeWidth={1.8} />
                <span>{item.label}</span>
              </button>
            )
          })}
        </nav>
        <p className="privacy-note">{syncSettings
          ? <>データは端末に保存し、<br />Claude用の写しをクラウドに送ります</>
          : <>すべてのデータは<br />この端末だけに保存されます</>}</p>
      </aside>

      <main className="main-content">
        {view === 'dashboard' && (
          <Dashboard expenses={expenses} categories={categories} budgets={budgets} onNavigate={setView} onDeleteExpense={deleteExpense} />
        )}
        {view === 'expense' && (
          <ExpenseForm categories={categories} paymentMethods={paymentMethods} expenses={expenses} onSave={addExpense} />
        )}
        {view === 'budget' && (
          <BudgetView categories={categories} budgets={budgets} expenses={expenses} onSave={saveBudgets} />
        )}
        {view === 'settings' && (
          <SettingsView
            categories={categories}
            paymentMethods={paymentMethods}
            expenseCount={expenses.length}
            onAddCategory={addCategory}
            onRenameCategory={renameCategory}
            onDeleteCategory={deleteCategory}
            onAddPaymentMethod={addPaymentMethod}
            onRenamePaymentMethod={renamePaymentMethod}
            onDeletePaymentMethod={deletePaymentMethod}
            onExportCsv={exportCsv}
            onExportBackup={exportBackup}
            onImportBackup={importBackup}
            syncSettings={syncSettings}
            syncStatus={syncStatus}
            onConnectSync={connectSync}
            onDisconnectSync={disconnectSync}
            onSyncNow={syncNow}
            onRestoreFromCloud={restoreFromCloud}
          />
        )}
      </main>

      <nav className="bottom-nav" aria-label="メインメニュー">
        {navItems.map((item) => {
          const Icon = item.icon
          return (
            <button key={item.id} className={view === item.id ? 'active' : ''} onClick={() => setView(item.id)}>
              <Icon size={21} strokeWidth={1.8} />
              <span>{item.label}</span>
            </button>
          )
        })}
      </nav>

      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  )
}
