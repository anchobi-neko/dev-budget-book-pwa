import { ChangeEvent, FormEvent, useRef, useState } from 'react'
import { Archive, Check, ChevronRight, Download, FileUp, HardDrive, Home, Pencil, Plus, ShieldCheck, Trash2, X } from 'lucide-react'
import type { Category, PaymentMethod } from '../types'

interface SettingsViewProps {
  categories: Category[]
  paymentMethods: PaymentMethod[]
  expenseCount: number
  onAddCategory: (name: string) => Promise<void>
  onRenameCategory: (id: string, name: string) => Promise<void>
  onDeleteCategory: (id: string) => Promise<boolean>
  onAddPaymentMethod: (name: string) => Promise<void>
  onRenamePaymentMethod: (id: string, name: string) => Promise<void>
  onDeletePaymentMethod: (id: string) => Promise<boolean>
  onExportCsv: () => void
  onExportBackup: () => Promise<void>
  onImportBackup: (file: File) => Promise<void>
}

interface EditableListProps {
  items: Array<{ id: string; name: string }>
  addLabel: string
  placeholder: string
  onAdd: (name: string) => Promise<void>
  onRename: (id: string, name: string) => Promise<void>
  onDelete: (id: string) => Promise<boolean>
}

function EditableList({ items, addLabel, placeholder, onAdd, onRename, onDelete }: EditableListProps) {
  const [newName, setNewName] = useState('')
  const [editingId, setEditingId] = useState('')
  const [editingName, setEditingName] = useState('')
  const [busy, setBusy] = useState(false)

  async function handleAdd(event: FormEvent) {
    event.preventDefault()
    const name = newName.trim()
    if (!name || items.some((item) => item.name === name)) return
    setBusy(true)
    try {
      await onAdd(name)
      setNewName('')
    } finally {
      setBusy(false)
    }
  }

  function startEditing(item: { id: string; name: string }) {
    setEditingId(item.id)
    setEditingName(item.name)
  }

  async function saveEditing() {
    const name = editingName.trim()
    if (!name) return
    setBusy(true)
    try {
      await onRename(editingId, name)
      setEditingId('')
    } finally {
      setBusy(false)
    }
  }

  async function removeItem(item: { id: string; name: string }) {
    if (!window.confirm(`「${item.name}」を削除しますか？`)) return
    setBusy(true)
    try {
      await onDelete(item.id)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="editable-list">
      <div className="editable-rows">
        {items.map((item) => (
          <div className="editable-row" key={item.id}>
            {editingId === item.id ? (
              <>
                <input
                  value={editingName}
                  onChange={(event) => setEditingName(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') saveEditing()
                    if (event.key === 'Escape') setEditingId('')
                  }}
                  autoFocus
                  maxLength={30}
                  aria-label="名前を編集"
                />
                <button className="row-action confirm" type="button" onClick={saveEditing} disabled={busy} aria-label="変更を保存"><Check size={17} /></button>
                <button className="row-action" type="button" onClick={() => setEditingId('')} aria-label="編集をキャンセル"><X size={17} /></button>
              </>
            ) : (
              <>
                <span className="editable-name">{item.name}</span>
                <button className="row-action" type="button" onClick={() => startEditing(item)} aria-label={`${item.name}を編集`}><Pencil size={16} /></button>
                <button className="row-action danger" type="button" onClick={() => removeItem(item)} disabled={busy} aria-label={`${item.name}を削除`}><Trash2 size={16} /></button>
              </>
            )}
          </div>
        ))}
      </div>
      <form className="add-row" onSubmit={handleAdd}>
        <input value={newName} onChange={(event) => setNewName(event.target.value)} placeholder={placeholder} maxLength={30} aria-label={placeholder} />
        <button type="submit" disabled={!newName.trim() || busy}><Plus size={17} /> {addLabel}</button>
      </form>
    </div>
  )
}

export default function SettingsView(props: SettingsViewProps) {
  const backupInput = useRef<HTMLInputElement>(null)
  const [restoring, setRestoring] = useState(false)

  async function handleBackupFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file || !window.confirm('現在の支出・予算・設定を、バックアップの内容に置き換えますか？')) return

    setRestoring(true)
    try {
      await props.onImportBackup(file)
    } catch {
      // The parent displays a specific validation message.
    } finally {
      setRestoring(false)
    }
  }

  return (
    <div className="page settings-page">
      <header className="page-header">
        <div>
          <span className="eyebrow">PREFERENCES</span>
          <h1>設定</h1>
          <p>使い方に合わせて、家計の分類と保存方法を整えます。</p>
        </div>
      </header>

      <div className="settings-grid">
        <section className="content-card settings-card">
          <div className="settings-card-heading">
            <div className="settings-icon"><span>分</span></div>
            <div><h2>カテゴリ</h2><p>支出を分ける項目を管理します</p></div>
            <span className="count-badge">{props.categories.length}</span>
          </div>
          <EditableList
            items={props.categories}
            addLabel="カテゴリを追加"
            placeholder="新しいカテゴリ名"
            onAdd={props.onAddCategory}
            onRename={props.onRenameCategory}
            onDelete={props.onDeleteCategory}
          />
        </section>

        <section className="content-card settings-card">
          <div className="settings-card-heading">
            <div className="settings-icon"><span>払</span></div>
            <div><h2>支払い方法</h2><p>カードや決済手段を管理します</p></div>
            <span className="count-badge">{props.paymentMethods.length}</span>
          </div>
          <EditableList
            items={props.paymentMethods}
            addLabel="支払い方法を追加"
            placeholder="例：PayPay"
            onAdd={props.onAddPaymentMethod}
            onRename={props.onRenamePaymentMethod}
            onDelete={props.onDeletePaymentMethod}
          />
        </section>

        <section className="content-card settings-card data-card">
          <div className="settings-card-heading">
            <div className="settings-icon"><HardDrive size={19} /></div>
            <div><h2>データ</h2><p>{props.expenseCount}件の支出を端末内に保存中</p></div>
          </div>
          <button className="settings-menu-row" onClick={props.onExportBackup}>
            <span className="settings-menu-icon"><Archive size={18} /></span>
            <span><strong>全データをバックアップ</strong><small>ファイル、iCloud Drive、Google Driveなどに保存</small></span>
            <ChevronRight size={18} />
          </button>
          <button className="settings-menu-row" onClick={() => backupInput.current?.click()} disabled={restoring}>
            <span className="settings-menu-icon"><FileUp size={18} /></span>
            <span><strong>{restoring ? '復元しています…' : 'バックアップから復元'}</strong><small>支出・予算・カテゴリ・支払い方法をまとめて復元</small></span>
            <ChevronRight size={18} />
          </button>
          <input ref={backupInput} className="sr-only" type="file" accept="application/json,.json" onChange={handleBackupFile} />
          <button className="settings-menu-row" onClick={props.onExportCsv}>
            <span className="settings-menu-icon"><Download size={18} /></span>
            <span><strong>CSVを書き出す</strong><small>バックアップや表計算での分析に</small></span>
            <ChevronRight size={18} />
          </button>
          <div className="privacy-panel">
            <ShieldCheck size={20} />
            <div><strong>通常は外部送信なし</strong><p>普段の家計データは端末内だけに保存されます。バックアップ時のみ、あなたが選んだ保存先へファイルを渡します。</p></div>
          </div>
        </section>

        <section className="content-card settings-card install-card">
          <div className="settings-card-heading">
            <div className="settings-icon"><Home size={19} /></div>
            <div><h2>ホーム画面に追加</h2><p>iPhoneでアプリのように使えます</p></div>
          </div>
          <ol className="install-steps">
            <li><span>1</span><p>Safariの共有ボタンをタップ</p></li>
            <li><span>2</span><p>「ホーム画面に追加」を選択</p></li>
            <li><span>3</span><p>右上の「追加」で完了</p></li>
          </ol>
        </section>
      </div>
    </div>
  )
}
