/**
 * The central tools (hub.ts) for Claude and other AI apps, over the Model Context Protocol. One request, one answer: no
 * session and no stream. Speaks 2026-07-28, which has no handshake, and the older versions that start with initialize.
 * The key in "Authorization: Bearer …" says who is asking; app/api/mcp/route.ts turns it into a person.
 */
import { HUB_RULES, HUB_TOOLS, type HubCall } from './hub.ts'

const MODERN = '2026-07-28'
const LEGACY = ['2025-11-25', '2025-06-18', '2025-03-26']
const INFO = { name: 'protopia', title: 'Protopia', version: '1.0.0' }
const META = 'io.modelcontextprotocol/'
type Json = Record<string, unknown>
const obj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? v as Json : {})

const INSTRUCTIONS = `Protopia's portal: stays and guests, beds, money, tasks, projects, the order of events, the schedule, events, meals, shopping, laundry, WhatsApp and email, the playbook and the community's memory. Call catalogue first: it lists every table and action.
${HUB_RULES}
- Something that "waits for their yes" is not done. Show the person its label word for word and call confirm only after they said yes to it in the chat.`

const idOnly = { type: 'object', required: ['id'], properties: { id: { type: 'string', description: 'The id that change or do returned' } } } as const
const TOOLS = [
  { name: 'catalogue', title: 'What there is', description: 'Every table with its columns, every action, today\'s date and who you act for. Call this first.', inputSchema: { type: 'object', properties: {} }, annotations: { readOnlyHint: true } },
  ...HUB_TOOLS.map(t => ({ name: t.name, title: { read: 'Look up', change: 'Change rows', do: 'Run an action' }[t.name], description: t.description, inputSchema: t.input_schema, annotations: t.name === 'read' ? { readOnlyHint: true } : { readOnlyHint: false, destructiveHint: true } })),
  { name: 'confirm', title: 'Do what was waiting', description: 'Do a change that waits for the person\'s yes. Only after they said yes to its label in this chat, never on your own.', inputSchema: idOnly, annotations: { readOnlyHint: false, destructiveHint: true } },
  { name: 'cancel', title: 'Drop what was waiting', description: 'Drop a change that waits for the person\'s yes.', inputSchema: idOnly, annotations: { readOnlyHint: false, destructiveHint: false } },
  { name: 'undo', title: 'Undo', description: 'Take back something that change did. Actions can\'t be undone this way.', inputSchema: idOnly, annotations: { readOnlyHint: false, destructiveHint: true } },
]

export interface McpAnswer { status: number; body: Json | null }

/** `body` is the parsed request; `version` the MCP-Protocol-Version header */
export async function answerMcp(body: unknown, version: string | null, call: HubCall): Promise<McpAnswer> {
  const m = obj(body)
  const id = typeof m.id === 'string' || typeof m.id === 'number' ? m.id : null
  const error = (status: number, code: number, message: string, data?: unknown): McpAnswer => ({ status, body: { jsonrpc: '2.0', id, error: { code, message, ...(data ? { data } : {}) } } })
  if (m.jsonrpc !== '2.0' || typeof m.method !== 'string') return error(400, -32600, 'Send one JSON-RPC 2.0 request.')
  // A notification has no id and gets no answer
  if (!('id' in m)) return { status: 202, body: null }
  if (id === null) return error(400, -32600, 'The id must be a text or a number.')

  const params = obj(m.params)
  const asked = obj(params._meta)[`${META}protocolVersion`] ?? (m.method === 'initialize' ? undefined : version)
  const supported = [MODERN, ...LEGACY]
  if (typeof asked === 'string' && !supported.includes(asked)) return error(400, -32022, 'Unsupported protocol version', { supported, requested: asked })
  const modern = asked === MODERN || m.method === 'server/discover'
  const result = (r: Json, cached = false): McpAnswer => ({
    status: 200,
    body: { jsonrpc: '2.0', id, result: { ...(modern ? { resultType: 'complete', ...(cached ? { ttlMs: 3_600_000, cacheScope: 'private' } : {}), _meta: { [`${META}serverInfo`]: INFO } } : {}), ...r } },
  })

  switch (m.method) {
    case 'initialize': {
      const want = params.protocolVersion
      return result({ protocolVersion: typeof want === 'string' && LEGACY.includes(want) ? want : LEGACY[0], capabilities: { tools: {} }, serverInfo: INFO, instructions: INSTRUCTIONS })
    }
    case 'server/discover': return result({ supportedVersions: supported, capabilities: { tools: {} }, instructions: INSTRUCTIONS }, true)
    case 'ping': return result({})
    case 'tools/list': return result({ tools: TOOLS }, true)
    case 'tools/call': {
      const tool = TOOLS.find(t => t.name === params.name)
      if (!tool) return error(400, -32602, `There is no tool ${String(params.name)}`)
      const out = await call(tool.name, obj(params.arguments)).catch((e: unknown): Json => { console.error('MCP tool failed', e instanceof Error ? e.message : e); return { error: 'That failed. Try again in a moment.' } })
      const text = tool.name === 'catalogue' && typeof out.text === 'string' ? `You act for ${String(out.person)} (${String(out.role)}, id ${String(out.person_id)}). Today is ${String(out.today)}.\n\n${out.text}` : JSON.stringify(out)
      return result({ content: [{ type: 'text', text }], isError: 'error' in out })
    }
    default: return error(modern ? 404 : 200, -32601, `Unknown method ${m.method}`)
  }
}
