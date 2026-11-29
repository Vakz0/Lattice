/**
 * Local timetable changes: edits on ADE slots (keyed by UID) and slots the
 * user adds. Stored in userData/courses/user.json — never sent anywhere, and
 * kept across ADE refreshes (edits only override the fields they carry).
 */
import { app } from 'electron'
import { randomUUID } from 'node:crypto'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { diffCourseEdit, makeCustomCourse } from '../../shared/courses'
import type { CourseEvent, CourseEventInput, CourseUserData } from '../../shared/types'

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

function filePath(): string {
  return path.join(app.getPath('userData'), 'courses', 'user.json')
}

function empty(): CourseUserData {
  return { edits: Object.create(null) as CourseUserData['edits'], custom: [] }
}

function sanitize(raw: unknown): CourseUserData {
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

export function createCourseUserStore() {
  let data: CourseUserData = empty()
  let loaded: Promise<void> | null = null

  function ensureLoaded(): Promise<void> {
    if (!loaded) {
      loaded = fsp
        .readFile(filePath(), 'utf8')
        .then((text) => {
          data = sanitize(JSON.parse(text))
        })
        .catch(() => {
          data = empty()
        })
    }
    return loaded
  }

  async function save(): Promise<void> {
    const file = filePath()
    await fsp.mkdir(path.dirname(file), { recursive: true })
    await fsp.writeFile(file, JSON.stringify({ edits: data.edits, custom: data.custom }, null, 2), 'utf8')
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
    get: () => data,
    add,
    update,
    remove,
    reset,
  }
}
