// ステートレスな Streamable HTTP の MCP サーバー（読み取り専用ツールのみなので、セッションもSSEも使わない）
import { TOOLS, ToolInputError } from './tools'

const SUPPORTED_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']

const INSTRUCTIONS = `個人の家計簿アプリ「余白」のデータを読み取るためのサーバーです。
- 金額はすべて日本円。支出の spent / net_amount は「支払額 − 返金予定額（割り勘・立替）」の実質負担額です。
- 予算はカテゴリごと・月ごとに設定されています。
- データは端末のアプリから同期された写しなので、get_overview の last_synced_at が古ければ、その旨を添えて答えてください。
- 読み取り専用です。支出の記録や予算の変更はできません。`

interface JsonRpcRequest {
  jsonrpc: '2.0'
  id?: string | number | null
  method: string
  params?: Record<string, unknown>
}

type JsonRpcResponse =
  | { jsonrpc: '2.0'; id: string | number | null; result: unknown }
  | { jsonrpc: '2.0'; id: string | number | null; error: { code: number; message: string } }

function isRequest(value: unknown): value is JsonRpcRequest {
  return typeof value === 'object' && value !== null
    && (value as JsonRpcRequest).jsonrpc === '2.0'
    && typeof (value as JsonRpcRequest).method === 'string'
}

async function handleMessage(db: D1Database, message: unknown): Promise<JsonRpcResponse | null> {
  if (!isRequest(message)) {
    return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } }
  }

  // id のないものは通知なので返事をしない
  if (message.id === undefined) return null
  const id = message.id
  const params = message.params ?? {}

  switch (message.method) {
    case 'initialize': {
      const requested = typeof params.protocolVersion === 'string' ? params.protocolVersion : ''
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: SUPPORTED_VERSIONS.includes(requested) ? requested : SUPPORTED_VERSIONS[0],
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: 'yohaku-budget', title: '余白 家計簿', version: '1.0.0' },
          instructions: INSTRUCTIONS
        }
      }
    }
    case 'ping':
      return { jsonrpc: '2.0', id, result: {} }
    case 'tools/list':
      return {
        jsonrpc: '2.0',
        id,
        result: {
          tools: TOOLS.map(({ name, title, description, inputSchema, annotations }) => ({ name, title, description, inputSchema, annotations }))
        }
      }
    case 'tools/call': {
      const tool = TOOLS.find((item) => item.name === params.name)
      if (!tool) return { jsonrpc: '2.0', id, error: { code: -32602, message: `Unknown tool: ${String(params.name)}` } }
      const args = typeof params.arguments === 'object' && params.arguments !== null ? params.arguments as Record<string, unknown> : {}
      console.log('mcp tools/call', tool.name, JSON.stringify(args))
      try {
        const output = await tool.run(db, args)
        return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: JSON.stringify(output) }] } }
      } catch (error) {
        const text = error instanceof ToolInputError ? error.message : 'データの読み取りに失敗しました'
        if (!(error instanceof ToolInputError)) console.error('tool failed', tool.name, error)
        return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text }], isError: true } }
      }
    }
    default:
      return { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${message.method}` } }
  }
}

export async function handleMcp(request: Request, db: D1Database): Promise<Response> {
  if (request.method !== 'POST') {
    return new Response('Method Not Allowed', { status: 405, headers: { Allow: 'POST' } })
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return Response.json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, { status: 400 })
  }

  const messages = Array.isArray(body) ? body : [body]
  const responses = (await Promise.all(messages.map((message) => handleMessage(db, message))))
    .filter((response): response is JsonRpcResponse => response !== null)

  if (responses.length === 0) return new Response(null, { status: 202 })
  return Response.json(Array.isArray(body) ? responses : responses[0])
}
