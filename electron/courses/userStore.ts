/**
 * Local timetable changes: edits on ADE slots (keyed by UID) and slots the
 * user adds. Persisted as JSON at `file()`, never sent to ADE, and kept across
 * its refreshes (edits only override the fields they carry). Every change is
 * stamped so `notionSync.ts` can merge several PCs slot by slot.
 *
 * No Electron import: the MCP server (`mcp/`) shares this store with the app.
 * Writes are atomic (tmp + rename) since both processes may touch the file.
 */
import { randomUUID } from 'node:crypto'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { diffCourseEdit, makeCustomCourse } from '../../shared/courses'
import type { CourseEvent, CourseEventInput, CourseUserData } from '../../shared/types'

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

function empty(): CourseUserData {
  return {
    edits: Object.create(null) as CourseUserData['edits'],
    custom: [],
    stamps: Object.create(null) as Record<string, number>,
  }
}

export function sanitizeCourseUserData(raw: unknown): CourseUserData {
  const out = empty()
  if (!raw || typeof raw !== 'object') return out
  const r = raw as Partial<CourseUserData>
  if (r.edits && typeof r.edits === 'object') {
    for (const [id, edit] of Object.entries(r.edits)) {
      if (!DANGEROUS_KEYS.has(id) && edit && typeof edit === 'object') out.edits[id] = edit
    }
  }
  if (Array.isArray(r.custom)) {
    out.custom = r.custom.filter(
      (e): e is CourseEvent =>
        Boolean(e) && typeof e.id === 'string' && typeof e.start === 'string' && typeof e.end === 'string',
    )
  }
  if (r.stamps && typeof r.stamps === 'object') {
    for (const [id, at] of Object.entries(r.stamps)) {
      if (!DANGEROUS_KEYS.has(id) && Number.isFinite(at)) out.stamps = { ...out.stamps, [id]: at }
    }
  }
  return out
}

export function createCourseUserStoreAt(file: () => string) {
  let data: CourseUserData = empty()
  let loaded: Promise<void> | null = null
  /** Last text read or written — lets a file watcher skip our own writes. */
  let lastText = ''
  let queue: Promise<unknown> = Promise.resolve()

  /** Runs changes one at a time so a reload never drops one being saved. */
  function exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const run = queue.then(fn)
    queue = run.catch(() => undefined)
    return run
  }

  async function readFile(): Promise<void> {
    try {
      const text = await fsp.readFile(file(), 'utf8')
      lastText = text
      data = sanitizeCourseUserData(JSON.parse(text))
    } catch {
      data = empty()
    }
  }

  function ensureLoaded(): Promise<void> {
    if (!loaded) loaded = readFile()
    return loaded
  }

  /** Re-reads the file; resolves true when its content changed since our last read/write. */
  async function reload(): Promise<boolean> {
    const before = lastText
    loaded = readFile()
    await loaded
    return lastText !== before
  }

  async function save(): Promise<void> {
    const target = file()
    await fsp.mkdir(path.dirname(target), { recursive: true })
    const text = JSON.stringify({ edits: data.edits, custom: data.custom, stamps: data.stamps }, null, 2)
    const tmp = `${target}.${process.pid}.tmp`
    await fsp.writeFile(tmp, text, 'utf8')
    await fsp.rename(tmp, target)
    lastText = text
  }

  /** Strictly increasing, so a change always beats the version it replaces. */
  function touch(id: string): void {
    data.stamps = { ...data.stamps, [id]: Math.max(Date.now(), (data.stamps?.[id] ?? 0) + 1) }
  }

  /**
   * Applies a merge on the file's current content. Unlike `reload`, an
   * unreadable file aborts: it must not be mistaken for an empty timetable.
   */
  async function merge<T>(fn: (current: CourseUserData) => { changed: boolean; result: T }): Promise<T> {
    const text = await fsp.readFile(file(), 'utf8').catch((err: NodeJS.ErrnoException) => {
      if (err.code === 'ENOENT') return '{}'
      throw err
    })
    data = sanitizeCourseUserData(JSON.parse(text))
    loaded = Promise.resolve()
    lastText = text
    const { changed, result } = fn(data)
    if (changed) await save()
    return result
  }

  function isCustom(id: string): boolean {
    return data.custom.some((e) => e.id === id)
  }

  async function add(input: CourseEventInput): Promise<CourseEvent> {
    await ensureLoaded()
    const event = makeCustomCourse(`custom-${randomUUID()}`, input)
    data.custom.push(event)
    touch(event.id)
    await save()
    return event
  }

  /** `original` is the ADE event for feed slots (null for custom ones). */
  async function update(id: string, input: CourseEventInput, original: CourseEvent | null): Promise<boolean> {
    await ensureLoaded()
    if (DANGEROUS_KEYS.has(id)) return false
    if (isCustom(id)) {
      data.custom = data.custom.map((e) => (e.id === id ? makeCustomCourse(id, input) : e))
    } else if (original) {
      const edit = diffCourseEdit(original, input)
      if (edit) data.edits[id] = edit
      else delete data.edits[id]
    } else {
      return false
    }
    touch(id)
    await save()
    return true
  }

  /** Custom slot → deleted; ADE slot → hidden (restorable with `reset`). */
  async function remove(id: string): Promise<void> {
    await ensureLoaded()
    if (DANGEROUS_KEYS.has(id)) return
    if (isCustom(id)) data.custom = data.custom.filter((e) => e.id !== id)
    else data.edits[id] = { hidden: true }
    touch(id)
    await save()
  }

  async function reset(id: string): Promise<void> {
    await ensureLoaded()
    if (DANGEROUS_KEYS.has(id)) return
    delete data.edits[id]
    touch(id)
    await save()
  }

  return {
    ensureLoaded,
    reload: () => exclusive(reload),
    get: () => data,
    merge: <T>(fn: (current: CourseUserData) => { changed: boolean; result: T }) => exclusive(() => merge(fn)),
    add: (input: CourseEventInput) => exclusive(() => add(input)),
    update: (id: string, input: CourseEventInput, original: CourseEvent | null) =>
      exclusive(() => update(id, input, original)),
    remove: (id: string) => exclusive(() => remove(id)),
    reset: (id: string) => exclusive(() => reset(id)),
  }
}

export type CourseUserStore = ReturnType<typeof createCourseUserStoreAt>
