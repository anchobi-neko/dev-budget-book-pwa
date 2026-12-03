import { createBackup, parseBackup } from './backup'
import type { BackupData } from './types'

const SETTINGS_KEY = 'yohaku-sync-settings'
const LAST_SYNCED_KEY = 'yohaku-last-synced-at'

export interface SyncSettings {
  endpoint: string
  token: string
}

export type SyncStatus =
  | { kind: 'off' }
  | { kind: 'syncing' }
  | { kind: 'ok'; at: string }
  | { kind: 'offline' }
  | { kind: 'error'; message: string; refusedEmpty?: boolean }

export function normalizeEndpoint(value: string): string {
  return value.trim().replace(/\/+$/, '').replace(/\/mcp$/, '')
}

export function loadSyncSettings(): SyncSettings | null {
  try {
    const value = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? 'null') as SyncSettings | null
    return value?.endpoint && value.token ? value : null
  } catch {
    return null
  }
}

export function saveSyncSettings(settings: SyncSettings | null) {
  if (settings) localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings))
  else {
    localStorage.removeItem(SETTINGS_KEY)
    localStorage.removeItem(LAST_SYNCED_KEY)
  }
}

export function loadLastSyncedAt(): string | null {
  return localStorage.getItem(LAST_SYNCED_KEY)
}

async function request(settings: SyncSettings, path: string, init: RequestInit = {}): Promise<Response> {
  let response: Response
  try {
    response = await fetch(`${settings.endpoint}${path}`, {
      ...init,
      headers: { ...init.headers, Authorization: `Bearer ${settings.token}` }
    })
  } catch {
    throw new Error(navigator.onLine ? '同期先に接続できません。URLを確認してください' : 'オフラインです')
  }
  if (response.status === 401) throw new Error('同期キーが正しくありません')
  return response
}

export async function pushSnapshot(settings: SyncSettings, data: BackupData, options: { force?: boolean } = {}): Promise<SyncStatus> {
  const response = await request(settings, `/api/snapshot${options.force ? '?force=1' : ''}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: createBackup(data)
  })
  const body = await response.json().catch(() => ({})) as { status?: string; syncedAt?: string; error?: string }

  if (response.ok && body.status === 'ok' && body.syncedAt) {
    localStorage.setItem(LAST_SYNCED_KEY, body.syncedAt)
    return { kind: 'ok', at: body.syncedAt }
  }
  if (body.status === 'refused_empty') {
    return { kind: 'error', refusedEmpty: true, message: 'この端末の支出が0件のため、クラウドの写しを上書きしませんでした。「クラウドから復元」で戻せます' }
  }
  if (body.status === 'stale') {
    return { kind: 'error', message: 'クラウドにより新しいデータがあります。端末の時計を確認してください' }
  }
  return { kind: 'error', message: body.error ?? `同期に失敗しました（${response.status}）` }
}

export async function fetchSnapshot(settings: SyncSettings): Promise<BackupData> {
  const response = await request(settings, '/api/snapshot')
  if (!response.ok) throw new Error(`クラウドのデータを取得できませんでした（${response.status}）`)
  return parseBackup(await response.text())
}
