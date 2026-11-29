/**
 * Local timetable changes: edits on ADE slots (keyed by UID) and slots the
 * user adds. Persisted as JSON at `file()` — never sent anywhere, and kept
 * across ADE refreshes (edits only override the fields they carry).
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
  return { edits: Object.create(null) as CourseUserData['edits'], custom: [] }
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
  return out
}

export function createCourseUserStoreAt(file: () => string) {
  let data: CourseUserData = empty()
  let loaded: Promise<void> | null = null
  /** Last text read or written — lets a file watcher skip our own writes. */
  let lastText = ''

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
    const text = JSON.stringify({ edits: data.edits, custom: data.custom }, null, 2)
    const tmp = `${target}.${process.pid}.tmp`
    await fsp.writeFile(tmp, text, 'utf8')
    await fsp.rename(tmp, target)
    lastText = text
  }

  function isCustom(id: string): boolean {
    return data.custom.some((e) => e.id === id)
  }

  async function add(input: CourseEventInput): Promise<CourseEvent> {
    await ensureLoaded()
    const event = makeCustomCourse(`custom-${randomUUID()}`, input)
    data.custom.push(event)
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
    await save()
    return true
  }

  /** Custom slot → deleted; ADE slot → hidden (restorable with `reset`). */
  async function remove(id: string): Promise<void> {
    await ensureLoaded()
    if (DANGEROUS_KEYS.has(id)) return
    if (isCustom(id)) data.custom = data.custom.filter((e) => e.id !== id)
    else data.edits[id] = { hidden: true }
    await save()
  }

  async function reset(id: string): Promise<void> {
    await ensureLoaded()
    if (DANGEROUS_KEYS.has(id)) return
    delete data.edits[id]
    await save()
  }

  return {
    ensureLoaded,
    reload,
    get: () => data,
    add,
    update,
    remove,
    reset,
  }
}

export type CourseUserStore = ReturnType<typeof createCourseUserStoreAt>
