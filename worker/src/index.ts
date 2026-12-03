import { createBackup, MAX_BACKUP_SIZE, parseBackup } from '../../src/backup'
import { handleMcp } from './mcp'
import { applySnapshot, getMeta, readSnapshot } from './store'

export interface Env {
  DB: D1Database
  /** Claude（MCP）用の読み取りキー */
  MCP_TOKEN: string
  /** PWAの同期用キー（書き込みできる） */
  SYNC_TOKEN: string
  /** PWAを置いているオリジン（カンマ区切り） */
  ALLOWED_ORIGINS: string
}

const encoder = new TextEncoder()

async function sameSecret(given: string | null, expected: string | undefined): Promise<boolean> {
  if (!given || !expected) return false
  const [a, b] = await Promise.all([
    crypto.subtle.digest('SHA-256', encoder.encode(given)),
    crypto.subtle.digest('SHA-256', encoder.encode(expected))
  ])
  return crypto.subtle.timingSafeEqual(a, b)
}

function bearer(request: Request): string | null {
  const header = request.headers.get('Authorization')
  return header?.startsWith('Bearer ') ? header.slice(7).trim() : null
}

function corsHeaders(request: Request, env: Env): Record<string, string> {
  const origin = request.headers.get('Origin')
  const allowed = (env.ALLOWED_ORIGINS ?? '').split(',').map((item) => item.trim()).filter(Boolean)
  if (!origin || !allowed.includes(origin)) return {}
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin'
  }
}

function json(body: unknown, status: number, headers: Record<string, string>): Response {
  return Response.json(body, { status, headers })
}

async function handleApi(request: Request, env: Env, url: URL): Promise<Response> {
  const cors = corsHeaders(request, env)
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })

  if (!env.SYNC_TOKEN) return json({ error: 'SYNC_TOKEN is not configured' }, 500, cors)
  if (!(await sameSecret(bearer(request), env.SYNC_TOKEN))) return json({ error: 'unauthorized' }, 401, cors)

  if (url.pathname === '/api/status' && request.method === 'GET') {
    const meta = await getMeta(env.DB)
    return json({ exportedAt: meta.exported_at ?? null, syncedAt: meta.synced_at ?? null }, 200, cors)
  }

  if (url.pathname === '/api/snapshot' && request.method === 'GET') {
    const snapshot = await readSnapshot(env.DB)
    return new Response(createBackup(snapshot.data), {
      headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8', 'X-Synced-At': snapshot.syncedAt ?? '' }
    })
  }

  if (url.pathname === '/api/snapshot' && request.method === 'PUT') {
    if (Number(request.headers.get('Content-Length') ?? 0) > MAX_BACKUP_SIZE) return json({ error: 'too large' }, 413, cors)
    const text = await request.text()
    if (text.length > MAX_BACKUP_SIZE) return json({ error: 'too large' }, 413, cors)

    let data
    let exportedAt: string
    try {
      data = parseBackup(text)
      exportedAt = String((JSON.parse(text) as { exportedAt: unknown }).exportedAt)
      if (Number.isNaN(Date.parse(exportedAt))) throw new Error('exportedAt が不正です')
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : 'invalid snapshot' }, 400, cors)
    }

    const result = await applySnapshot(env.DB, data, exportedAt, { force: url.searchParams.get('force') === '1' })
    console.log('sync', JSON.stringify(result))
    return json(result, result.status === 'ok' ? 200 : 409, cors)
  }

  return json({ error: 'not found' }, 404, cors)
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)

    if (url.pathname === '/mcp') {
      if (!env.MCP_TOKEN) return new Response('MCP_TOKEN is not configured', { status: 500 })
      const token = request.headers.get('X-API-Key') ?? bearer(request)
      if (!(await sameSecret(token, env.MCP_TOKEN))) return new Response('Unauthorized', { status: 401 })
      // Duetなどから実際に呼ばれたかを `wrangler tail` で確認できるように残す
      console.log('mcp', request.method, request.headers.get('User-Agent') ?? '-')
      return handleMcp(request, env.DB)
    }

    if (url.pathname.startsWith('/api/')) return handleApi(request, env, url)

    if (url.pathname === '/') return new Response('yohaku-budget api', { headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
    return new Response('Not Found', { status: 404 })
  }
} satisfies ExportedHandler<Env>
