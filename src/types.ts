export interface Category {
  id: string
  name: string
}

export interface PaymentMethod {
  id: string
  name: string
}

export interface Expense {
  id: string
  date: string
  amount: number
  categoryId: string
  place?: string
  paymentMethod: string
  memo: string
  refundAmount: number
  createdAt: string
}

export interface Budget {
  id: string
  month: string
  categoryId: string
  amount: number
}

export interface BackupData {
  expenses: Expense[]
  categories: Category[]
  budgets: Budget[]
  paymentMethods: PaymentMethod[]
}

export type ViewName = 'dashboard' | 'expense' | 'budget' | 'settings'
