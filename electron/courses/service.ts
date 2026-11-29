/**
 * Timetable service (`courses`): keeps the last imported iCal feed in memory
 * and on disk (offline-friendly), refreshes it a few times a day, and pushes
 * `courses-updated` to every window. Only runs while an enabled widget
 * declares the `courses` service; does nothing until a feed URL is saved.
 */
import { app } from 'electron'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { errorMessage } from '../../shared/errors'
import type { AppConfig, CourseEvent, CoursesState } from '../../shared/types'
import { broadcastToAllWindows } from '../notify'
import { applyCourseUserData } from '../../shared/courses'
import type { CourseEventInput } from '../../shared/types'
import { fetchCourseEvents } from './fetch'
import { courseUserDataPath, createCourseUserStore } from './userData'

/** Feed re-download cadence (timetables change rarely). */
const REFRESH_EVERY_MS = 4 * 60 * 60 * 1000
/** Staleness check tick — cheap, survives sleep/resume drift. */
const TICK_MS = 15 * 60 * 1000
/** Retry sooner after a failed download. */
const RETRY_AFTER_ERROR_MS = 20 * 60 * 1000
/** Drop events older than this from memory and cache. */
const KEEP_PAST_DAYS = 30

interface CacheFile {
  fetchedAt: string
  /** Fingerprint of the feed URL so a changed link invalidates the cache. */
  source: string
  events: CourseEvent[]
}

function cachePath(): string {
  return path.join(app.getPath('userData'), 'courses', 'cache.json')
}

/** Not the URL itself (it embeds a private token): host + length + tail. */
function sourceFingerprint(url: string): string {
  try {
    return `${new URL(url).host}:${url.length}:${url.slice(-8)}`
  } catch {
    return `invalid:${url.length}`
  }
}

function prunePast(events: CourseEvent[]): CourseEvent[] {
  const cutoff = new Date(Date.now() - KEEP_PAST_DAYS * 86_400_000).toISOString()
  return events.filter((e) => e.end >= cutoff)
}

export function createCoursesService(deps: { getConfig: () => AppConfig }) {
  let events: CourseEvent[] = []
  let fetchedAt: string | null = null
  let lastError: string | null = null
  let lastAttemptAt = 0
  let running = false
  let inFlight: Promise<CoursesState> | null = null
  let timer: NodeJS.Timeout | null = null
  let loadedSource: string | null = null
  let watcher: fs.FSWatcher | null = null
  let watchDebounce: NodeJS.Timeout | null = null
  const userStore = createCourseUserStore()

  /**
   * Picks up slots written by another process (the Lattice MCP server used by
   * an AI assistant). Watches the folder: atomic writes replace the file.
   */
  function watchUserFile(): void {
    if (watcher) return
    const file = courseUserDataPath()
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true })
      watcher = fs.watch(path.dirname(file), (_event, name) => {
        if (name && String(name) !== path.basename(file)) return
        if (watchDebounce) clearTimeout(watchDebounce)
        watchDebounce = setTimeout(() => {
          void userStore.reload().then((changed) => {
            if (changed) push()
          })
        }, 200)
      })
      watcher.on('error', () => {
        watcher?.close()
        watcher = null
      })
    } catch (err) {
      console.error('Courses user file watch failed', err)
    }
  }

  function feedUrl(): string | null {
    const url = deps.getConfig().courses?.icalUrl?.trim()
    return url ? url : null
  }

  function getState(): CoursesState {
    return {
      configured: Boolean(feedUrl()),
      // Feed + the user's local edits / added slots.
      events: applyCourseUserData(events, userStore.get()),
      fetchedAt,
      error: lastError,
    }
  }

  function push(): void {
    broadcastToAllWindows('courses-updated', getState())
  }

  async function loadCache(url: string): Promise<void> {
    const source = sourceFingerprint(url)
    if (loadedSource === source) return
    loadedSource = source
    try {
      const raw = JSON.parse(await fsp.readFile(cachePath(), 'utf8')) as Partial<CacheFile>
      if (raw.source !== source || !Array.isArray(raw.events)) return
      events = prunePast(raw.events)
      fetchedAt = typeof raw.fetchedAt === 'string' ? raw.fetchedAt : null
    } catch {
      // No cache yet — the first import creates it.
    }
  }

  async function writeCache(url: string): Promise<void> {
    if (!fetchedAt) return
    const file = cachePath()
    const body: CacheFile = { fetchedAt, source: sourceFingerprint(url), events }
    try {
      await fsp.mkdir(path.dirname(file), { recursive: true })
      await fsp.writeFile(file, JSON.stringify(body), 'utf8')
    } catch (err) {
      console.error('Courses cache write failed', err)
    }
  }

  async function clearCache(): Promise<void> {
    events = []
    fetchedAt = null
    lastError = null
    loadedSource = null
    lastAttemptAt = 0
    await fsp.rm(cachePath(), { force: true }).catch(() => undefined)
  }

  /** Downloads the feed now (deduped). Keeps the previous events on failure. */
  function refresh(): Promise<CoursesState> {
    if (inFlight) return inFlight
    const url = feedUrl()
    if (!url) return Promise.resolve(getState())
    lastAttemptAt = Date.now()
    inFlight = (async () => {
      await loadCache(url)
      try {
        events = prunePast(await fetchCourseEvents(url))
        fetchedAt = new Date().toISOString()
        lastError = null
        await writeCache(url)
      } catch (err) {
        lastError = errorMessage(err, 'Import de l’emploi du temps impossible.')
        console.error('Courses refresh failed:', lastError)
      }
      push()
      return getState()
    })().finally(() => {
      inFlight = null
    })
    return inFlight
  }

  function isStale(): boolean {
    const sinceAttempt = Date.now() - lastAttemptAt
    if (lastError && sinceAttempt < RETRY_AFTER_ERROR_MS) return false
    if (!fetchedAt) return true
    return Date.now() - new Date(fetchedAt).getTime() >= REFRESH_EVERY_MS
  }

  function tick(): void {
    if (running && feedUrl() && isStale()) void refresh()
  }

  async function start(): Promise<void> {
    if (running) return
    running = true
    await userStore.ensureLoaded()
    watchUserFile()
    const url = feedUrl()
    if (url) {
      await loadCache(url)
      if (events.length) push()
    }
    tick()
    timer = setInterval(tick, TICK_MS)
  }

  function stop(): void {
    running = false
    if (timer) clearInterval(timer)
    timer = null
    watcher?.close()
    watcher = null
    if (watchDebounce) clearTimeout(watchDebounce)
    watchDebounce = null
  }

  /** Called after the user saves or removes the feed URL. */
  async function onUrlChanged(): Promise<CoursesState> {
    await clearCache()
    if (!feedUrl()) {
      push()
      return getState()
    }
    return refresh()
  }

  /** Applies a local change, then pushes the merged timetable to every window. */
  async function mutate(fn: () => Promise<unknown>): Promise<CoursesState> {
    await userStore.ensureLoaded()
    await fn()
    push()
    return getState()
  }

  return {
    getState,
    addEvent: (input: CourseEventInput) => mutate(() => userStore.add(input)),
    updateEvent: (id: string, input: CourseEventInput) =>
      mutate(() => userStore.update(id, input, events.find((e) => e.id === id) ?? null)),
    deleteEvent: (id: string) => mutate(() => userStore.remove(id)),
    resetEvent: (id: string) => mutate(() => userStore.reset(id)),
    refresh,
    start,
    stop,
    isRunning: () => running,
    onUrlChanged,
    /** Resume from sleep: re-check staleness right away. */
    onResume: tick,
  }
}

export type CoursesService = ReturnType<typeof createCoursesService>
