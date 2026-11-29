/**
 * Turns raw iCal events into timetable entries. Understands the ADE (INSA Lyon)
 * export layout and degrades to SUMMARY/LOCATION for any other feed. Pure.
 *
 * ADE DESCRIPTION layout (after unescaping):
 *   [FIMI-1-S1-EC-PH-AV1:CM] Physique 1      ← code + kind + readable name
 *   (gr32 amphi Coriolis)                    ← optional note in parentheses
 *   FIMI:1:S1::PH-AV1:CM::AV1                ← group lines (contain ':')
 *   DALMAS Florent                           ← teachers
 *   (Exporté le:29/11/2026 14:27)
 */
import type { CourseEdit, CourseEvent, CourseEventInput, CourseUserData } from './types/courses'
import type { IcalEvent } from './ical'

const BRACKET_RE = /^\[([^\]]+)\]\s*(.*)$/

export const COURSE_KIND_LABELS: Record<string, string> = {
  CM: 'CM',
  TD: 'TD',
  TP: 'TP',
  EV: 'Éval',
  PR: 'Projet',
}

export function courseKindLabel(kind: string | null): string | null {
  if (!kind || kind === 'EDT') return null
  return COURSE_KIND_LABELS[kind] ?? kind
}

/** `[FIMI-1-S1-EC-PH-AV1:CM]` → code `PH-AV1`, kind `CM`. */
export function parseAdeBracket(inner: string): { code: string | null; kind: string | null } {
  const colon = inner.lastIndexOf(':')
  const kind = colon >= 0 ? inner.slice(colon + 1).trim() || null : null
  const path = colon >= 0 ? inner.slice(0, colon) : inner
  // Course code is after "-EC-" (enseignement) or "~" (créneau), else the last two segments.
  const ec = /-EC-(.+)$/.exec(path)
  if (ec) return { code: ec[1], kind }
  const tilde = path.split('~')
  if (tilde.length > 1) return { code: tilde[tilde.length - 1] || null, kind }
  return { code: null, kind }
}

/** Drops the bilingual tail (" /English name") and stray trailing dashes. */
export function cleanCourseTitle(raw: string): string {
  let title = raw.trim()
  const slash = title.indexOf(' /')
  if (slash > 0) title = title.slice(0, slash)
  return title.replace(/\s*-\s*$/, '').trim()
}

/** `106-01-01 - Amphi Vannier` → `Amphi Vannier`; bare room codes stay. */
export function cleanLocation(raw: string): string | null {
  const value = raw.trim()
  if (!value) return null
  const parts = value.split(',').map((part) => {
    const p = part.trim()
    const dash = p.indexOf(' - ')
    return dash > 0 && /^[\d-]+$/.test(p.slice(0, dash)) ? p.slice(dash + 3).trim() : p
  })
  return parts.filter(Boolean).join(', ') || null
}

const TEACHER_RE = /^[A-ZÀ-ÖØ-Ý][A-ZÀ-ÖØ-Ý' -]+ [A-ZÀ-ÖØ-Ý][\p{L}' -]*$/u

function parseAdeDescription(description: string) {
  const lines = description.split('\n').map((l) => l.trim())
  let bracketIdx = -1
  let bracket: RegExpExecArray | null = null
  for (let i = 0; i < lines.length; i += 1) {
    bracket = BRACKET_RE.exec(lines[i])
    if (bracket) {
      bracketIdx = i
      break
    }
  }
  if (!bracket) return null

  const { code, kind } = parseAdeBracket(bracket[1])
  const name = bracket[2]

  let note: string | null = null
  const teachers: string[] = []
  for (let i = bracketIdx + 1; i < lines.length; i += 1) {
    const line = lines[i]
    if (!line) continue
    if (line.startsWith('(Export')) break
    if (line.startsWith('(') && line.endsWith(')')) {
      if (note === null && i === bracketIdx + 1) note = line.slice(1, -1).trim() || null
      continue
    }
    if (line.includes(':')) continue
    if (TEACHER_RE.test(line)) teachers.push(line)
  }

  return { code, kind, name, note, teachers }
}

function overlaps(a: CourseEvent, b: CourseEvent): boolean {
  return a.start < b.end && b.start < a.end
}

export function toCourseEvent(event: IcalEvent): CourseEvent | null {
  if (!event.start || event.allDay) return null
  const end = event.end && event.end > event.start ? event.end : event.start
  const ade = parseAdeDescription(event.description)
  const fallbackTitle = event.summary.replace(/\s+#\d+$/, '').trim()

  let title = ade ? cleanCourseTitle(ade.name) : ''
  if (!title) title = fallbackTitle || 'Cours'

  const kind = ade?.kind ?? null
  let isSlot = false
  if (kind === 'EDT' && /^créneau(\s|$)/i.test(title)) {
    // « Créneau ACT - Elections délégués » → real event « Elections délégués »;
    // a bare « Créneau EPS » is only a reserved slot.
    const detail = title.replace(/^créneau\s+\S+\s*-?\s*/i, '').trim()
    if (detail) title = detail
    else isSlot = true
  }

  return {
    id: event.uid ?? `${event.start}|${title}`,
    start: event.start,
    end,
    title,
    code: ade?.code ?? null,
    kind,
    location: cleanLocation(event.location),
    teachers: ade?.teachers ?? [],
    note: ade?.note ?? null,
    isSlot,
  }
}

/**
 * Normalizes, sorts by start, and drops placeholder slots (« Créneau EPS »)
 * hidden behind a real course at the same time.
 */
export function buildCourseEvents(events: IcalEvent[]): CourseEvent[] {
  const all = events
    .map(toCourseEvent)
    .filter((e): e is CourseEvent => e !== null)
    .sort((a, b) => (a.start === b.start ? a.end.localeCompare(b.end) : a.start.localeCompare(b.start)))

  const real = all.filter((e) => !e.isSlot)
  return all.filter((e) => !e.isSlot || !real.some((r) => overlaps(r, e)))
}

const SHORT_TITLE_MAX = 26

/**
 * Compact name for tight spots (calendar chips, taskbar): drops ADE suffixes
 * like « S1 AV1 », and falls back to the course code for very long names.
 */
export function shortCourseTitle(event: Pick<CourseEvent, 'title' | 'code'>): string {
  const title = event.title.replace(/\s+S\d+(\s+AV\d+)?$/i, '').trim()
  if (title.length <= SHORT_TITLE_MAX || !event.code) return title
  return event.code.replace(/-AV\d+$/i, '')
}

const EDIT_FIELDS = ['title', 'kind', 'location', 'note', 'start', 'end', 'taskId', 'done'] as const

function sortByStart(events: CourseEvent[]): CourseEvent[] {
  return events.sort((a, b) =>
    a.start === b.start ? a.end.localeCompare(b.end) : a.start.localeCompare(b.start),
  )
}

/**
 * Feed events + the user's local edits and added slots. Edits only override
 * the fields they carry, so a later ADE change to another field still shows.
 */
export function applyCourseUserData(feed: CourseEvent[], data: CourseUserData): CourseEvent[] {
  const out: CourseEvent[] = []
  for (const event of feed) {
    const edit = data.edits[event.id]
    if (!edit) {
      out.push(event)
      continue
    }
    if (edit.hidden) continue
    const next: CourseEvent = { ...event, edited: true }
    for (const key of EDIT_FIELDS) {
      if (key in edit) (next as unknown as Record<string, unknown>)[key] = edit[key]
    }
    out.push(next)
  }
  for (const custom of data.custom) out.push({ ...custom, isCustom: true, isSlot: false })
  return sortByStart(out)
}

/**
 * The minimal edit turning `original` into `patch` — only changed fields are
 * kept; returns null when nothing differs (the slot is back to ADE's values).
 */
export function diffCourseEdit(original: CourseEvent, patch: CourseEventInput): CourseEdit | null {
  const edit: CourseEdit = {}
  const norm = (v: string | null | undefined) => (v && v.trim() ? v.trim() : null)
  if (patch.title.trim() && patch.title.trim() !== original.title) edit.title = patch.title.trim()
  if ('kind' in patch && norm(patch.kind) !== norm(original.kind)) edit.kind = norm(patch.kind)
  if ('location' in patch && norm(patch.location) !== norm(original.location)) edit.location = norm(patch.location)
  if ('note' in patch && norm(patch.note) !== norm(original.note)) edit.note = norm(patch.note)
  if (patch.start !== original.start) edit.start = patch.start
  if (patch.end !== original.end) edit.end = patch.end
  if ('taskId' in patch && norm(patch.taskId) !== norm(original.taskId ?? null)) edit.taskId = norm(patch.taskId)
  if ('done' in patch && Boolean(patch.done) !== Boolean(original.done)) edit.done = Boolean(patch.done)
  return Object.keys(edit).length ? edit : null
}

/** Builds a user-added slot from the editor input. */
export function makeCustomCourse(id: string, input: CourseEventInput): CourseEvent {
  return {
    id,
    start: input.start,
    end: input.end > input.start ? input.end : input.start,
    title: input.title.trim() || 'Sans titre',
    code: null,
    kind: input.kind?.trim() || null,
    location: input.location?.trim() || null,
    teachers: [],
    note: input.note?.trim() || null,
    isSlot: false,
    taskId: input.taskId || null,
    isCustom: true,
    ...(input.done ? { done: true } : {}),
  }
}

/** Minutes since local midnight of an ISO instant. */
function localMinutes(iso: string): number {
  const d = new Date(iso)
  return d.getHours() * 60 + d.getMinutes()
}

/**
 * Hour span covering every course (whole hours), so a week timeline shows
 * gaps like ADE does. Falls back to 8 h–18 h when there is nothing to show.
 */
export function timelineRange(
  events: Pick<CourseEvent, 'start' | 'end'>[],
  fallback: [number, number] = [8, 18],
): { startHour: number; endHour: number } {
  if (!events.length) return { startHour: fallback[0], endHour: fallback[1] }
  let min = Infinity
  let max = -Infinity
  for (const e of events) {
    min = Math.min(min, localMinutes(e.start))
    const end = localMinutes(e.end)
    // An event ending at local midnight belongs to the end of its day.
    max = Math.max(max, end === 0 && e.end > e.start ? 24 * 60 : end)
  }
  const startHour = Math.max(0, Math.min(fallback[0], Math.floor(min / 60)))
  const endHour = Math.min(24, Math.max(fallback[1], Math.ceil(max / 60)))
  return { startHour, endHour }
}

export interface TimelineBlock<T> {
  event: T
  /** Offset from the top of the timeline, in % of its height. */
  top: number
  /** Height in % of the timeline. */
  height: number
  /** Side-by-side column for overlapping events (0-based) and their count. */
  lane: number
  lanes: number
}

/** Positions a day's sessions on a vertical timeline; overlaps share the width. */
export function layoutDayTimeline<T extends Pick<CourseEvent, 'start' | 'end'>>(
  events: T[],
  startHour: number,
  endHour: number,
): TimelineBlock<T>[] {
  const span = Math.max(1, (endHour - startHour) * 60)
  const sorted = [...events].sort((a, b) => a.start.localeCompare(b.start))
  const blocks: TimelineBlock<T>[] = []

  let cluster: TimelineBlock<T>[] = []
  let laneEnds: string[] = []
  let clusterEnd = ''
  const flush = () => {
    for (const b of cluster) b.lanes = laneEnds.length
    cluster = []
    laneEnds = []
  }

  for (const event of sorted) {
    if (cluster.length && event.start >= clusterEnd) flush()
    let lane = laneEnds.findIndex((end) => end <= event.start)
    if (lane === -1) {
      lane = laneEnds.length
      laneEnds.push(event.end)
    } else {
      laneEnds[lane] = event.end
    }
    clusterEnd = cluster.length && clusterEnd > event.end ? clusterEnd : event.end

    const from = Math.max(0, localMinutes(event.start) - startHour * 60)
    const rawTo = localMinutes(event.end)
    const to = Math.min(span, (rawTo === 0 && event.end > event.start ? 24 * 60 : rawTo) - startHour * 60)
    const block: TimelineBlock<T> = {
      event,
      top: (from / span) * 100,
      height: (Math.max(15, to - from) / span) * 100,
      lane,
      lanes: 1,
    }
    cluster.push(block)
    blocks.push(block)
  }
  flush()
  return blocks
}

/** `8:00` (no leading zero, like ADE). */
export function formatCourseHour(iso: string): string {
  const d = new Date(iso)
  return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`
}

/** Local `YYYY-MM-DD` of an ISO instant. */
export function courseDayKey(iso: string): string {
  const d = new Date(iso)
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${m}-${day}`
}

/** `08:00` in local time. */
export function formatCourseTime(iso: string): string {
  const d = new Date(iso)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

export function groupCoursesByDay(events: CourseEvent[]): Map<string, CourseEvent[]> {
  const map = new Map<string, CourseEvent[]>()
  for (const event of events) {
    const key = courseDayKey(event.start)
    const bucket = map.get(key)
    if (bucket) bucket.push(event)
    else map.set(key, [event])
  }
  return map
}

/** Ongoing course first, else the next one to start after `now`. */
export function currentOrNextCourse(events: CourseEvent[], now: Date = new Date()): CourseEvent | null {
  const t = now.toISOString()
  for (const e of events) {
    if (e.end > t) return e
  }
  return null
}

/** Ensures the URL is an http(s) link (feeds are usually https). */
export function normalizeCalendarUrl(raw: string): string | null {
  const value = raw.trim().replace(/^webcal:\/\//i, 'https://')
  if (!value) return null
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
    return url.toString()
  } catch {
    return null
  }
}
