/**
 * Lattice MCP server (stdio). Lets an AI assistant (Claude Desktop, Claude
 * Code…) read the timetable + Notion tasks, plan study sessions as timetable
 * slots, and follow what was done. Outputs are terse plain text on purpose:
 * every token of a tool result is paid for in the assistant's context.
 *
 * Data: the same files the app uses (userData = %APPDATA%\lattice-desk, or
 * LATTICE_DATA_DIR). The app watches courses/user.json and refreshes itself.
 * Protocol: newline-delimited JSON-RPC 2.0 over stdin/stdout (no SDK needed).
 */
import { createInterface } from 'node:readline'
import { handleTool, TOOLS } from './tools'

// stdout carries the protocol only — route any library logging to stderr.
console.log = console.info = console.debug = (...args: unknown[]) => console.error(...args)

const SERVER_INFO = { name: 'lattice', version: '1.0.0' }
const DEFAULT_PROTOCOL = '2025-06-18'

const INSTRUCTIONS = [
  'Lattice = emploi du temps (cours ADE + créneaux perso) et tâches Notion de l’utilisateur.',
  'Heures locales, dates YYYY-MM-DD, heures HH:MM. Les ids courts entre [] identifient un créneau, t:xxxxxxxx une tâche.',
  'Pour planifier des révisions : agenda (avec free) → save_slots en un seul appel groupé, kind "REV", lier la tâche (task), détailler le contenu dans note.',
  'Pour le suivi : progress. Un créneau passé non fait = manqué. L’utilisateur peut modifier les créneaux dans l’app : relire avant de modifier.',
].join('\n')

function send(message: unknown): void {
  process.stdout.write(`${JSON.stringify(message)}\n`)
}

type Rpc = { jsonrpc: '2.0'; id?: string | number | null; method?: string; params?: Record<string, unknown> }

async function handle(msg: Rpc): Promise<void> {
  const { id, method, params } = msg
  if (id === undefined || id === null || !method) return // notification / response
  const reply = (result: unknown) => send({ jsonrpc: '2.0', id, result })
  switch (method) {
    case 'initialize':
      reply({
        protocolVersion: typeof params?.protocolVersion === 'string' ? params.protocolVersion : DEFAULT_PROTOCOL,
        capabilities: { tools: {} },
        serverInfo: SERVER_INFO,
        instructions: INSTRUCTIONS,
      })
      return
    case 'ping':
      reply({})
      return
    case 'tools/list':
      reply({ tools: TOOLS })
      return
    case 'tools/call': {
      const name = String(params?.name ?? '')
      const args = (params?.arguments ?? {}) as Record<string, unknown>
      try {
        reply({ content: [{ type: 'text', text: await handleTool(name, args) }] })
      } catch (err) {
        const text = err instanceof Error ? err.message : String(err)
        reply({ content: [{ type: 'text', text: `Erreur : ${text}` }], isError: true })
      }
      return
    }
    default:
      send({ jsonrpc: '2.0', id, error: { code: -32601, message: `Méthode inconnue : ${method}` } })
  }
}

const rl = createInterface({ input: process.stdin })
rl.on('line', (line) => {
  const trimmed = line.trim()
  if (!trimmed) return
  let msg: Rpc
  try {
    msg = JSON.parse(trimmed) as Rpc
  } catch {
    send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'JSON invalide' } })
    return
  }
  void handle(msg).catch((err) => console.error('lattice-mcp:', err))
})
rl.on('close', () => process.exit(0))
