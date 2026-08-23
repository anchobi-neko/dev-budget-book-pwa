import type { BackupData, Budget, Category, Expense, PaymentMethod } from './types'

const DB_NAME = 'yohaku-budget-db'
const DB_VERSION = 1

export const DEFAULT_CATEGORIES: Category[] = [
  { id: 'cat-food', name: '食費' },
  { id: 'cat-social', name: '交際費' },
  { id: 'cat-transport', name: '交通費' },
  { id: 'cat-hobby', name: '趣味' },
  { id: 'cat-growth', name: '自己投資' },
  { id: 'cat-fixed', name: '固定費' },
  { id: 'cat-beauty', name: '美容' },
  { id: 'cat-daily', name: '日用品' },
  { id: 'cat-special', name: '特別費' },
  { id: 'cat-other', name: 'その他' }
]

export const DEFAULT_PAYMENT_METHODS: PaymentMethod[] = [
  { id: 'pay-cash', name: '現金' },
  { id: 'pay-card', name: 'クレジットカード' },
  { id: 'pay-emoney', name: '電子マネー' },
  { id: 'pay-olive', name: 'Olive' }
]

type StoreName = 'expenses' | 'categories' | 'budgets' | 'paymentMethods'

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION)

    request.onupgradeneeded = () => {
      const database = request.result
      const transaction = request.transaction
      if (!transaction) return

      if (!database.objectStoreNames.contains('expenses')) {
        const store = database.createObjectStore('expenses', { keyPath: 'id' })
        store.createIndex('date', 'date')
        store.createIndex('categoryId', 'categoryId')
      }

      if (!database.objectStoreNames.contains('categories')) {
        const store = database.createObjectStore('categories', { keyPath: 'id' })
        DEFAULT_CATEGORIES.forEach((category) => store.add(category))
      }

      if (!database.objectStoreNames.contains('budgets')) {
        const store = database.createObjectStore('budgets', { keyPath: 'id' })
        store.createIndex('month', 'month')
        store.createIndex('categoryId', 'categoryId')
      }

      if (!database.objectStoreNames.contains('paymentMethods')) {
        const store = database.createObjectStore('paymentMethods', { keyPath: 'id' })
        DEFAULT_PAYMENT_METHODS.forEach((method) => store.add(method))
      }
    }

    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function getAll<T>(storeName: StoreName): Promise<T[]> {
  const database = await openDatabase()
  try {
    return await requestToPromise(database.transaction(storeName).objectStore(storeName).getAll())
  } finally {
    database.close()
  }
}

async function put<T>(storeName: StoreName, value: T): Promise<void> {
  const database = await openDatabase()
  try {
    await requestToPromise(database.transaction(storeName, 'readwrite').objectStore(storeName).put(value))
  } finally {
    database.close()
  }
}

async function remove(storeName: StoreName, id: string): Promise<void> {
  const database = await openDatabase()
  try {
    await requestToPromise(database.transaction(storeName, 'readwrite').objectStore(storeName).delete(id))
  } finally {
    database.close()
  }
}

async function replaceAllData(data: BackupData): Promise<void> {
  const database = await openDatabase()
  const storeNames: StoreName[] = ['expenses', 'categories', 'budgets', 'paymentMethods']

  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(storeNames, 'readwrite')
      transaction.oncomplete = () => resolve()
      transaction.onerror = () => reject(transaction.error)
      transaction.onabort = () => reject(transaction.error ?? new Error('データの復元が中断されました'))

      storeNames.forEach((storeName) => transaction.objectStore(storeName).clear())
      data.expenses.forEach((expense) => transaction.objectStore('expenses').put(expense))
      data.categories.forEach((category) => transaction.objectStore('categories').put(category))
      data.budgets.forEach((budget) => transaction.objectStore('budgets').put(budget))
      data.paymentMethods.forEach((method) => transaction.objectStore('paymentMethods').put(method))
    })
  } finally {
    database.close()
  }
}

export const budgetDb = {
  getExpenses: () => getAll<Expense>('expenses'),
  saveExpense: (expense: Expense) => put('expenses', expense),
  deleteExpense: (id: string) => remove('expenses', id),
  getCategories: () => getAll<Category>('categories'),
  saveCategory: (category: Category) => put('categories', category),
  deleteCategory: (id: string) => remove('categories', id),
  getBudgets: () => getAll<Budget>('budgets'),
  saveBudget: (budget: Budget) => put('budgets', budget),
  deleteBudget: (id: string) => remove('budgets', id),
  getPaymentMethods: () => getAll<PaymentMethod>('paymentMethods'),
  savePaymentMethod: (method: PaymentMethod) => put('paymentMethods', method),
  deletePaymentMethod: (id: string) => remove('paymentMethods', id),
  replaceAllData
}
