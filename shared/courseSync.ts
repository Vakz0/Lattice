/**
 * Pure logic for syncing timetable changes (added slots + ADE edits) between
 * PCs through a Notion database: one row per slot, last writer wins per slot.
 *
 * Each row has readable columns plus a `Lattice` column holding the exact
 * data and the values the columns had when written (`shown`). A column that
 * no longer matches `shown` was therefore edited by hand in Notion.
 */
import { extractPageId } from './notionIds'
import type { CourseEdit, CourseEvent, CourseUserData } from './types'

export const SYNC_COLUMNS = {
  when: { name: 'Horaire', type: 'date' },
  kind: { name: 'Type', type: 'select' },
  location: { name: 'Salle', type: 'rich_text' },
  note: { name: 'Note', type: 'rich_text' },
  task: { name: 'Tâche liée', type: 'url' },
  done: { name: 'Fait', type: 'checkbox' },
  hidden: { name: 'Masqué', type: 'checkbox' },
  data: { name: 'Lattice', type: 'rich_text' },
} as const

/** Slot values as displayed in the Notion columns. */
export interface SlotColumns {
  title: string
  start: string | null
  end: string | null
  kind: string | null
  location: string | null
  note: string | null
  taskId: string | null
  done: boolean
  hidden: boolean
}

export interface SlotEntry {
  edit?: CourseEdit
  custom?: CourseEvent
}

export interface RemoteSlot {
  pageId: string
  id: string
  /** Time of the last change (ms). */
  at: number
  /** null: nothing left to override (ADE slot un-hidden from Notion). */
  entry: SlotEntry | null
  columns: SlotColumns
  /** The row was created or edited by hand: its data column must be rewritten. */
  dirty: boolean
}

/** Per slot: its Notion page and the stamp last known to be on both sides. */
export type SyncedSlots = Record<string, { page: string; at: number }>

export interface SyncPlan {
  pull: RemoteSlot[]
  /** `pageId` null → create the row. */
  push: { id: string; pageId: string | null; prior: SlotColumns | null }[]
  trash: { id: string; pageId: string }[]
  /** Synced before but absent from the query: deleted in Notion, or index lag. */
  check: { id: string; pageId: string; at: number }[]
  inSync: { id: string; pageId: string; at: number }[]
  /** Too old: removed here too (their row is in `trash`). */
  expired: string[]
}

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype'])
/** Data saved before stamps existed: older than any stamped change. */
const LEGACY_STAMP = 1
const HOUR_MS = 3_600_000
/** Slots that ended longer ago are deleted, here and in Notion. */
const KEEP_PAST_MS = 14 * 24 * HOUR_MS

export function isExpired(end: string | null | undefined, now = Date.now()): boolean {
  return Boolean(end) && Date.parse(end as string) < now - KEEP_PAST_MS
}

type Props = Record<string, unknown>

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null)
const toIso = (ms: number) => new Date(ms).toISOString().replace('.000Z', 'Z')
const minute = (iso: string | null) => (iso ? Math.floor(Date.parse(iso) / 60_000) : null)

/** Notion refuses commas in select options (100 chars max). */
function selectName(kind: string | null | undefined): string | null {
  return str(kind)?.replace(/,/g, ' ').slice(0, 100).trim() || null
}

function notionId(value: string | null | undefined): string | null {
  if (!value) return null
  const id = extractPageId(value).toLowerCase()
  return /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id) ? id : null
}

export function entryOf(data: CourseUserData, id: string): SlotEntry | null {
  const custom = data.custom.find((e) => e.id === id)
  if (custom) return { custom }
  return Object.hasOwn(data.edits, id) ? { edit: data.edits[id] } : null
}

export function stampOf(data: CourseUserData, id: string): number {
  return data.stamps?.[id] ?? (entryOf(data, id) ? LEGACY_STAMP : 0)
}

/** Replaces (or removes, when null) a slot with a version from another PC. */
export function applyEntry(data: CourseUserData, id: string, entry: SlotEntry | null, at: number): void {
  data.custom = data.custom.filter((e) => e.id !== id)
  delete data.edits[id]
  if (entry?.custom) data.custom.push(entry.custom)
  else if (entry?.edit) data.edits[id] = entry.edit
  data.stamps = { ...data.stamps, [id]: at }
}

/** Forgets a slot without marking it as changed: every PC expires it by itself. */
export function forgetEntry(data: CourseUserData, id: string): void {
  data.custom = data.custom.filter((e) => e.id !== id)
  delete data.edits[id]
  const stamps = { ...data.stamps }
  delete stamps[id]
  data.stamps = stamps
}

/** Drops expired slots. `feed` dates the edits; must still include past courses. */
export function purgeExpired(data: CourseUserData, feed: CourseEvent[]): boolean {
  const old = data.custom.filter((e) => isExpired(e.end)).map((e) => e.id)
  for (const event of feed) {
    if (!Object.hasOwn(data.edits, event.id)) continue
    if (isExpired(data.edits[event.id].end ?? event.end)) old.push(event.id)
  }
  for (const id of old) forgetEntry(data, id)
  return old.length > 0
}

/** Column values for a slot. `base`: the ADE slot, or what the row showed before. */
export function columnsFor(
  entry: SlotEntry,
  base: Partial<SlotColumns> | CourseEvent | null | undefined,
): SlotColumns {
  const v: Partial<CourseEvent> = entry.custom ?? {
    ...(base as Partial<CourseEvent> | null | undefined),
    ...entry.edit,
  }
  return {
    title: str(v.title) ?? 'Cours ADE',
    start: v.start ?? null,
    end: v.end ?? null,
    kind: selectName(v.kind),
    location: str(v.location),
    note: str(v.note),
    taskId: notionId(v.taskId),
    done: Boolean(v.done),
    hidden: Boolean(entry.edit?.hidden),
  }
}

// ── Notion properties ────────────────────────────────────────────────────

function richText(text: string | null) {
  const parts: { type: 'text'; text: { content: string } }[] = []
  // Notion caps a text object at 2000 characters.
  for (let i = 0; text && i < text.length; i += 2000) {
    parts.push({ type: 'text', text: { content: text.slice(i, i + 2000) } })
  }
  return parts
}

export function toNotionProperties(
  titleProp: string,
  id: string,
  at: number,
  entry: SlotEntry,
  shown: SlotColumns,
): Props {
  const c = SYNC_COLUMNS
  return {
    [titleProp]: { title: richText(shown.title) },
    [c.when.name]: { date: shown.start ? { start: shown.start, end: shown.end } : null },
    [c.kind.name]: { select: shown.kind ? { name: shown.kind } : null },
    [c.location.name]: { rich_text: richText(shown.location) },
    [c.note.name]: { rich_text: richText(shown.note) },
    [c.task.name]: {
      url: shown.taskId ? `https://www.notion.so/${shown.taskId.replace(/-/g, '')}` : null,
    },
    [c.done.name]: { checkbox: shown.done },
    [c.hidden.name]: { checkbox: shown.hidden },
    [c.data.name]: { rich_text: richText(JSON.stringify({ id, at, ...entry, shown })) },
  }
}

function plainText(items: unknown): string {
  if (!Array.isArray(items)) return ''
  return items.map((i: { plain_text?: string }) => i?.plain_text ?? '').join('')
}

function readColumns(props: Record<string, Record<string, unknown> | undefined>): SlotColumns {
  const c = SYNC_COLUMNS
  const title = Object.values(props).find((p) => p?.type === 'title')?.title
  const date = props[c.when.name]?.date as { start?: string; end?: string | null } | null | undefined
  // A date without a time cannot be placed on the timeline.
  const time = (v: string | null | undefined) =>
    v && v.includes('T') && Number.isFinite(Date.parse(v)) ? toIso(Date.parse(v)) : null
  return {
    title: plainText(title).trim(),
    start: time(date?.start),
    end: time(date?.end),
    kind: str((props[c.kind.name]?.select as { name?: string } | null | undefined)?.name),
    location: str(plainText(props[c.location.name]?.rich_text)),
    note: str(plainText(props[c.note.name]?.rich_text)),
    taskId: notionId(props[c.task.name]?.url as string | null),
    done: Boolean(props[c.done.name]?.checkbox),
    hidden: Boolean(props[c.hidden.name]?.checkbox),
  }
}

/** Fields changed by hand in Notion since the row was last written. */
function manualChanges(now: SlotColumns, shown: SlotColumns): CourseEdit {
  const out: CourseEdit = {}
  if (now.title && now.title !== shown.title) out.title = now.title
  for (const key of ['kind', 'location', 'note', 'taskId'] as const) {
    if (now[key] !== shown[key]) out[key] = now[key]
  }
  if (now.done !== shown.done) out.done = now.done
  if (now.hidden !== shown.hidden) out.hidden = now.hidden
  if (now.start && (minute(now.start) !== minute(shown.start) || minute(now.end) !== minute(shown.end))) {
    const start = Date.parse(now.start)
    // End removed in Notion: keep the previous duration.
    const length = shown.start && shown.end ? Date.parse(shown.end) - Date.parse(shown.start) : HOUR_MS
    const end = now.end ? Date.parse(now.end) : start + length
    if (end > start) {
      out.start = now.start
      out.end = toIso(end)
    }
  }
  return out
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  Boolean(v) && typeof v === 'object' && !Array.isArray(v)

const isTime = (v: unknown): v is string => typeof v === 'string' && Number.isFinite(Date.parse(v))

function parseEdit(raw: Record<string, unknown>): CourseEdit {
  const edit: CourseEdit = {}
  if (str(raw.title)) edit.title = str(raw.title) as string
  for (const key of ['kind', 'location', 'note', 'taskId'] as const) {
    if (key in raw) edit[key] = str(raw[key])
  }
  if (isTime(raw.start)) edit.start = raw.start
  if (isTime(raw.end)) edit.end = raw.end
  if (typeof raw.done === 'boolean') edit.done = raw.done
  if (raw.hidden === true) edit.hidden = true
  return edit
}

function buildCustom(id: string, v: Record<string, unknown>): CourseEvent | null {
  if (!isTime(v.start) || !isTime(v.end)) return null
  return {
    id,
    start: v.start,
    end: v.end,
    title: str(v.title) ?? 'Sans titre',
    code: null,
    kind: str(v.kind),
    location: str(v.location),
    teachers: [],
    note: str(v.note),
    isSlot: false,
    taskId: str(v.taskId),
    isCustom: true,
    ...(v.done === true ? { done: true } : {}),
  }
}

/** Reads a database row; null when it is unusable (e.g. still being typed). */
export function parseRemoteSlot(page: Record<string, unknown>): RemoteSlot | null {
  const pageId = String(page.id ?? '')
  const props = page.properties as Record<string, Record<string, unknown> | undefined> | undefined
  if (!pageId || !props) return null
  const columns = readColumns(props)
  const editedAt = Date.parse(String(page.last_edited_time)) || LEGACY_STAMP
  const text = plainText(props[SYNC_COLUMNS.data.name]?.rich_text).trim()

  if (!text) {
    // Row added by hand. The id derives from the page, so every PC agrees on it.
    if (!columns.title || !columns.start) return null
    const id = `custom-${pageId}`
    const end = columns.end ?? toIso(Date.parse(columns.start) + HOUR_MS)
    const custom = buildCustom(id, { ...columns, end })
    return custom && { pageId, id, at: editedAt, entry: { custom }, columns: { ...columns, end }, dirty: true }
  }

  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return null
  }
  if (!isObject(raw) || !isObject(raw.shown)) return null
  const { id, at } = raw
  if (typeof id !== 'string' || !id || DANGEROUS_KEYS.has(id)) return null
  if (typeof at !== 'number' || !Number.isFinite(at) || at < LEGACY_STAMP) return null

  let entry: SlotEntry | null
  if (isObject(raw.custom)) {
    const custom = buildCustom(id, raw.custom)
    if (!custom) return null
    entry = { custom }
  } else if (isObject(raw.edit)) {
    entry = { edit: parseEdit(raw.edit) }
  } else {
    return null
  }

  const changes = manualChanges(columns, raw.shown as unknown as SlotColumns)
  if (!Object.keys(changes).length) return { pageId, id, at, entry, columns, dirty: false }

  const { hidden, ...fields } = changes
  if (entry.custom) {
    const custom = buildCustom(id, { ...entry.custom, ...fields })
    if (custom) entry = { custom }
  } else {
    const edit: CourseEdit = { ...entry.edit, ...fields }
    if (hidden === true) edit.hidden = true
    if (hidden === false) delete edit.hidden
    entry = Object.keys(edit).length ? { edit } : null
  }
  // `last_edited_time` is rounded down to the minute: stay above the written stamp.
  return { pageId, id, at: Math.max(editedAt, at + 1), entry, columns, dirty: true }
}

// ── Merge ────────────────────────────────────────────────────────────────

/** Decides, slot by slot, which side is newer. */
export function planCourseSync(local: CourseUserData, synced: SyncedSlots, rows: RemoteSlot[]): SyncPlan {
  const plan: SyncPlan = { pull: [], push: [], trash: [], check: [], inSync: [], expired: [] }

  // Two PCs may have created a row for the same ADE slot: keep one, the same everywhere.
  const byId = new Map<string, RemoteSlot>()
  for (const row of rows) {
    const other = byId.get(row.id)
    const wins = !other || row.at > other.at || (row.at === other.at && row.pageId < other.pageId)
    if (other) plan.trash.push({ id: row.id, pageId: wins ? other.pageId : row.pageId })
    if (wins) byId.set(row.id, row)
  }

  for (const row of byId.values()) {
    const { id, pageId, at } = row
    const localAt = stampOf(local, id)
    if (isExpired(row.columns.end) && at >= localAt) {
      plan.trash.push({ id, pageId })
      if (entryOf(local, id)) plan.expired.push(id)
      continue
    }
    const firstMeeting = at === localAt && !Object.hasOwn(synced, id)
    if (at > localAt || firstMeeting) {
      plan.pull.push(row)
      if (!row.entry) plan.trash.push({ id, pageId })
      else if (row.dirty) plan.push.push({ id, pageId, prior: row.columns })
      else plan.inSync.push({ id, pageId, at })
    } else if (!entryOf(local, id)) {
      plan.trash.push({ id, pageId })
    } else if (at < localAt || row.dirty) {
      plan.push.push({ id, pageId, prior: row.columns })
    } else {
      plan.inSync.push({ id, pageId, at })
    }
  }

  for (const id of [...Object.keys(local.edits), ...local.custom.map((e) => e.id)]) {
    if (byId.has(id)) continue
    const known = Object.hasOwn(synced, id) ? synced[id] : null
    if (known) plan.check.push({ id, pageId: known.page, at: known.at })
    else plan.push.push({ id, pageId: null, prior: null })
  }
  return plan
}
