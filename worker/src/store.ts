import type { BackupData } from '../../src/types'

type Value = string | number | null

interface TableDef<T> {
  table: string
  cols: string[]
  toRow: (item: T) => Value[]
}

const TABLES = {
  categories: {
    table: 'categories',
    cols: ['id', 'name'],
    toRow: (c) => [c.id, c.name]
  } satisfies TableDef<BackupData['categories'][number]>,
  paymentMethods: {
    table: 'payment_methods',
    cols: ['id', 'name'],
    toRow: (p) => [p.id, p.name]
  } satisfies TableDef<BackupData['paymentMethods'][number]>,
  expenses: {
    table: 'expenses',
    cols: ['id', 'date', 'amount', 'refund_amount', 'category_id', 'place', 'payment_method', 'memo', 'created_at'],
    toRow: (e) => [e.id, e.date, e.amount, e.refundAmount, e.categoryId, e.place ?? null, e.paymentMethod, e.memo, e.createdAt]
  } satisfies TableDef<BackupData['expenses'][number]>,
  budgets: {
    table: 'budgets',
    cols: ['id', 'month', 'category_id', 'amount'],
    toRow: (b) => [b.id, b.month, b.categoryId, b.amount]
  } satisfies TableDef<BackupData['budgets'][number]>
}

// D1は1クエリあたりのバインド変数が100個まで
const MAX_BINDINGS = 100

export type SyncResult =
  | { status: 'ok'; upserted: number; deleted: number; syncedAt: string }
  | { status: 'stale'; storedExportedAt: string }
  | { status: 'refused_empty'; storedExpenseCount: number }

async function getMeta(db: D1Database): Promise<Record<string, string>> {
  const { results } = await db.prepare('SELECT key, value FROM sync_meta').all<{ key: string; value: string }>()
  return Object.fromEntries(results.map((row) => [row.key, row.value]))
}

function chunk<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = []
  for (let i = 0; i < items.length; i += size) chunks.push(items.slice(i, i + size))
  return chunks
}

/** 既存の行と比べて、変わった行だけを書き込む（D1の書き込み行数を節約するため） */
async function diffTable<T>(db: D1Database, def: TableDef<T>, items: T[]) {
  const { results } = await db.prepare(`SELECT ${def.cols.join(', ')} FROM ${def.table}`).all<Record<string, Value>>()
  const existing = new Map(results.map((row) => [String(row.id), JSON.stringify(def.cols.map((col) => row[col] ?? null))]))

  const upserts: Value[][] = []
  const incomingIds = new Set<string>()
  for (const item of items) {
    const row = def.toRow(item)
    const id = String(row[0])
    incomingIds.add(id)
    if (existing.get(id) !== JSON.stringify(row)) upserts.push(row)
  }
  const deletes = [...existing.keys()].filter((id) => !incomingIds.has(id))

  const statements: D1PreparedStatement[] = []
  const placeholders = `(${def.cols.map(() => '?').join(', ')})`
  for (const rows of chunk(upserts, Math.floor(MAX_BINDINGS / def.cols.length))) {
    statements.push(db
      .prepare(`INSERT OR REPLACE INTO ${def.table} (${def.cols.join(', ')}) VALUES ${rows.map(() => placeholders).join(', ')}`)
      .bind(...rows.flat()))
  }
  for (const ids of chunk(deletes, MAX_BINDINGS)) {
    statements.push(db
      .prepare(`DELETE FROM ${def.table} WHERE id IN (${ids.map(() => '?').join(', ')})`)
      .bind(...ids))
  }
  return { statements, upserted: upserts.length, deleted: deletes.length }
}

export async function applySnapshot(
  db: D1Database,
  data: BackupData,
  exportedAt: string,
  options: { force?: boolean } = {}
): Promise<SyncResult> {
  const meta = await getMeta(db)

  // 古いスナップショットが後から届いても、新しいデータを巻き戻さない
  if (meta.exported_at && meta.exported_at > exportedAt) {
    return { status: 'stale', storedExportedAt: meta.exported_at }
  }

  // Safariのストレージ消去などで空になった端末が、クラウドの写しを消してしまうのを防ぐ
  if (!options.force && data.expenses.length === 0) {
    const row = await db.prepare('SELECT COUNT(*) AS count FROM expenses').first<{ count: number }>()
    if (row && row.count > 0) return { status: 'refused_empty', storedExpenseCount: row.count }
  }

  const diffs = await Promise.all([
    diffTable(db, TABLES.categories, data.categories),
    diffTable(db, TABLES.paymentMethods, data.paymentMethods),
    diffTable(db, TABLES.expenses, data.expenses),
    diffTable(db, TABLES.budgets, data.budgets)
  ])

  const syncedAt = new Date().toISOString()
  const metaStatement = db.prepare('INSERT OR REPLACE INTO sync_meta (key, value) VALUES (?, ?), (?, ?)')
    .bind('exported_at', exportedAt, 'synced_at', syncedAt)

  // batchは1つのトランザクションとして実行される
  await db.batch([...diffs.flatMap((diff) => diff.statements), metaStatement])

  return {
    status: 'ok',
    upserted: diffs.reduce((sum, diff) => sum + diff.upserted, 0),
    deleted: diffs.reduce((sum, diff) => sum + diff.deleted, 0),
    syncedAt
  }
}

export async function readSnapshot(db: D1Database): Promise<{ data: BackupData; exportedAt: string | null; syncedAt: string | null }> {
  const [categories, paymentMethods, expenses, budgets, meta] = await Promise.all([
    db.prepare('SELECT id, name FROM categories').all<{ id: string; name: string }>(),
    db.prepare('SELECT id, name FROM payment_methods').all<{ id: string; name: string }>(),
    db.prepare('SELECT * FROM expenses').all<Record<string, Value>>(),
    db.prepare('SELECT * FROM budgets').all<Record<string, Value>>(),
    getMeta(db)
  ])

  return {
    data: {
      categories: categories.results,
      paymentMethods: paymentMethods.results,
      expenses: expenses.results.map((row) => ({
        id: String(row.id),
        date: String(row.date),
        amount: Number(row.amount),
        refundAmount: Number(row.refund_amount),
        categoryId: String(row.category_id),
        ...(row.place === null ? {} : { place: String(row.place) }),
        paymentMethod: String(row.payment_method),
        memo: String(row.memo),
        createdAt: String(row.created_at)
      })),
      budgets: budgets.results.map((row) => ({
        id: String(row.id),
        month: String(row.month),
        categoryId: String(row.category_id),
        amount: Number(row.amount)
      }))
    },
    exportedAt: meta.exported_at ?? null,
    syncedAt: meta.synced_at ?? null
  }
}

export { getMeta }
