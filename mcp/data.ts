/** Data access for the MCP server: app files, config, Notion tasks, short ids. */
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { applyCourseUserData } from '../shared/courses'
import type { AppConfig, CourseEvent, NotionTask } from '../shared/types'
import { fetchNotionTasks } from '../electron/notion/fetch'
import { createCourseUserStoreAt } from '../electron/courses/userStore'

export function dataDir(): string {
  if (process.env.LATTICE_DATA_DIR) return process.env.LATTICE_DATA_DIR
  const appData = process.env.APPDATA ?? path.join(os.homedir(), 'AppData', 'Roaming')
  return path.join(appData, 'lattice-desk')
}

const userFile = () => path.join(dataDir(), 'courses', 'user.json')

/** Fresh store per call: another process (the app) may have written in between. */
export async function openCourseStore() {
  const store = createCourseUserStoreAt(userFile)
  await store.ensureLoaded()
  return store
}

/** ADE events from the app's offline cache (refreshed by the app). */
export async function readFeedEvents(): Promise<{ events: CourseEvent[]; fetchedAt: string | null }> {
  try {
    const raw = JSON.parse(await fsp.readFile(path.join(dataDir(), 'courses', 'cache.json'), 'utf8'))
    return {
      events: Array.isArray(raw.events) ? (raw.events as CourseEvent[]) : [],
      fetchedAt: typeof raw.fetchedAt === 'string' ? raw.fetchedAt : null,
    }
  } catch {
    return { events: [], fetchedAt: null }
  }
}

export async function loadTimetable() {
  const [store, feed] = await Promise.all([openCourseStore(), readFeedEvents()])
  return { store, feed: feed.events, fetchedAt: feed.fetchedAt, events: applyCourseUserData(feed.events, store.get()) }
}

export async function loadConfig(): Promise<AppConfig> {
  const file = path.join(dataDir(), 'config.json')
  let raw: Partial<AppConfig>
  try {
    raw = JSON.parse((await fsp.readFile(file, 'utf8')).replace(/^\uFEFF/, '')) as Partial<AppConfig>
  } catch {
    throw new Error(`Config Lattice introuvable (${file}). Lancer l’app une fois et connecter Notion.`)
  }
  return {
    refreshIntervalSeconds: 90,
    launchAtStartup: false,
    ...raw,
    notionToken: raw.notionToken ?? '',
    databaseId: raw.databaseId ?? '',
    properties: { title: 'Name', date: 'Date', tag: 'Tags', status: 'Priority', ...(raw.properties ?? {}) },
    filters: { hideCompleted: true, completedStatusValues: [], ...(raw.filters ?? {}) },
    demoMode: Boolean(raw.demoMode),
  } as AppConfig
}

let taskCache: { at: number; all: boolean; tasks: NotionTask[] } | null = null

/** Notion tasks; `all` includes completed ones. Cached 30 s within one chat turn. */
export async function getTasks(all = false): Promise<NotionTask[]> {
  if (taskCache && taskCache.all === all && Date.now() - taskCache.at < 30_000) return taskCache.tasks
  const config = await loadConfig()
  const off = (f: AppConfig['filters']) => ({ ...f, hideCompleted: all ? false : f.hideCompleted })
  const tasks = await fetchNotionTasks({
    ...config,
    filters: off(config.filters),
    projectSources: config.projectSources?.map((s) => ({ ...s, filters: off(s.filters) })),
  })
  taskCache = { at: Date.now(), all, tasks }
  return tasks
}

export function invalidateTasks(): void {
  taskCache = null
}

// ── Short ids ────────────────────────────────────────────────────────────

/** Slots: 6-char base36 hash of the stable id (ADE UIDs are long). */
export function slotShortId(id: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < id.length; i += 1) {
    h ^= id.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h.toString(36).padStart(6, '0').slice(-6)
}

/** Tasks: last 8 hex chars of the Notion page id (the leading ones are time-based and collide). */
export function taskShortId(id: string): string {
  return id.replace(/-/g, '').slice(-8)
}

function pickOne<T>(matches: T[], ref: string, what: string): T {
  if (matches.length === 1) return matches[0]
  throw new Error(matches.length ? `${what} « ${ref} » ambigu.` : `${what} « ${ref} » introuvable.`)
}

export function findSlot(events: CourseEvent[], ref: string): CourseEvent {
  const r = ref.replace(/^\[|\]$/g, '').trim()
  return pickOne(
    events.filter((e) => e.id === r || slotShortId(e.id) === r),
    ref,
    'Créneau',
  )
}

/** Accepts `t:1f2e3d4c`, a short prefix or a full Notion id/URL. */
export async function resolveTaskId(ref: string, known: string[] = []): Promise<string> {
  const r = ref.replace(/^t:/, '').replace(/-/g, '').trim().toLowerCase()
  const hex = /([0-9a-f]{32})/.exec(r)?.[1]
  if (hex) return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
  const local = [...new Set(known.filter((id) => taskShortId(id) === r))]
  if (local.length === 1) return local[0]
  return pickOne((await getTasks(true)).filter((t) => taskShortId(t.id) === r), ref, 'Tâche').id
}

export async function findTask(ref: string): Promise<NotionTask> {
  const id = await resolveTaskId(ref)
  return pickOne((await getTasks(true)).filter((t) => t.id === id), ref, 'Tâche')
}
