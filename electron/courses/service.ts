/**
 * Timetable service (`courses`): keeps the last imported iCal feed in memory
 * and on disk (offline-friendly), refreshes it a few times a day, and pushes
 * `courses-updated` to every window. Only runs while an enabled widget
 * declares the `courses` service; does nothing until a feed URL is saved.
 */
import { Client } from '@notionhq/client'
import { app } from 'electron'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { errorMessage } from '../../shared/errors'
import { extractDatabaseId } from '../../shared/notionIds'
import type { AppConfig, CourseEvent, CoursesState } from '../../shared/types'
import { broadcastToAllWindows } from '../notify'
import { applyCourseUserData } from '../../shared/courses'
import { isExpired, purgeExpired } from '../../shared/courseSync'
import type { CourseEventInput } from '../../shared/types'
import { fetchCourseEvents } from './fetch'
import { createNotionSync } from './notionSync'
import { courseSyncStatePath, courseUserDataPath, createCourseUserStore } from './userData'

/** Feed re-download cadence (timetables change rarely). */
const REFRESH_EVERY_MS = 4 * 60 * 60 * 1000
/** Staleness check tick — cheap, survives sleep/resume drift. */
const TICK_MS = 15 * 60 * 1000
/** Retry sooner after a failed download. */
const RETRY_AFTER_ERROR_MS = 20 * 60 * 1000
/** Picks up changes made on another PC or in Notion. */
const SYNC_EVERY_MS = 2 * 60 * 1000
/** Groups quick successive edits into one sync. */
const SYNC_DEBOUNCE_MS = 3000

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
  const notionSync = createNotionSync({
    store: userStore,
    stateFile: courseSyncStatePath,
    getFeed: () => events,
  })
  let syncTimer: NodeJS.Timeout | null = null
  let syncDebounce: NodeJS.Timeout | null = null
  let syncInFlight: Promise<void> | null = null
  let syncAgain = false
  let lastSyncAt: string | null = null
  let syncError: string | null = null

  function syncTarget(): { token: string; databaseId: string } | null {
    const config = deps.getConfig()
    const database = config.courses?.syncDatabaseId?.trim()
    if (!database || config.demoMode || !config.notionToken?.trim()) return null
    return { token: config.notionToken, databaseId: extractDatabaseId(database) }
  }

  /** Two-way sync with Notion (deduped); a request during a pass runs another one. */
  function syncNow(): Promise<void> {
    if (syncInFlight) {
      syncAgain = true
      return syncInFlight
    }
    syncInFlight = (async () => {
      do {
        syncAgain = false
        const target = syncTarget()
        if (!target) return
        try {
          await notionSync.sync(new Client({ auth: target.token }), target.databaseId)
          lastSyncAt = new Date().toISOString()
          syncError = null
        } catch (err) {
          syncError = errorMessage(err, 'Synchro Notion des créneaux impossible.')
          console.error('Courses sync failed:', syncError)
        }
        push()
      } while (syncAgain)
    })().finally(() => {
      syncInFlight = null
    })
    return syncInFlight
  }

  function scheduleSync(): void {
    if (!syncTarget()) return
    if (syncDebounce) clearTimeout(syncDebounce)
    syncDebounce = setTimeout(() => void syncNow(), SYNC_DEBOUNCE_MS)
  }

  /** Called after the sync database changed: forget the old status, sync now. */
  async function onSyncTargetChanged(): Promise<CoursesState> {
    // A pass on the previous database must not report its result for this one.
    await syncInFlight
    lastSyncAt = null
    syncError = null
    await syncNow()
    push()
    return getState()
  }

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
            if (!changed) return
            push()
            scheduleSync()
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
      sync: syncTarget() ? { lastSyncAt, error: syncError } : null,
    }
  }

  function push(): void {
    broadcastToAllWindows('courses-updated', getState())
  }

  /** Sets the feed without its old courses, and deletes the user's old slots. */
  async function setFeed(feed: CourseEvent[]): Promise<boolean> {
    let purged = false
    try {
      // Before dropping old courses: they give the date of the edits to delete.
      purged = await userStore.merge((data) => {
        const changed = purgeExpired(data, feed)
        return { changed, result: changed }
      })
    } catch (err) {
      console.error('Courses purge failed', err)
    }
    events = feed.filter((e) => !isExpired(e.end))
    return purged || events.length < feed.length
  }

  async function loadCache(url: string): Promise<void> {
    const source = sourceFingerprint(url)
    if (loadedSource === source) return
    loadedSource = source
    try {
      const raw = JSON.parse(await fsp.readFile(cachePath(), 'utf8')) as Partial<CacheFile>
      if (raw.source !== source || !Array.isArray(raw.events)) return
      await setFeed(raw.events)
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
        await setFeed(await fetchCourseEvents(url))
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

  async function tick(): Promise<void> {
    if (!running) return
    // A refresh sets the feed itself.
    if (!inFlight && (await setFeed(events))) push()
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
    await tick()
    if (!running) return
    timer = setInterval(() => void tick(), TICK_MS)
    void syncNow()
    syncTimer = setInterval(() => void syncNow(), SYNC_EVERY_MS)
  }

  function stop(): void {
    running = false
    if (timer) clearInterval(timer)
    timer = null
    if (syncTimer) clearInterval(syncTimer)
    syncTimer = null
    if (syncDebounce) clearTimeout(syncDebounce)
    syncDebounce = null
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
    scheduleSync()
    return getState()
  }

  return {
    getState,
    addEvent: (input: CourseEventInput) => mutate(() => userStore.add(input)),
    updateEvent: (id: string, input: CourseEventInput) =>
      mutate(() => userStore.update(id, input, events.find((e) => e.id === id) ?? null)),
    deleteEvent: (id: string) => mutate(() => userStore.remove(id)),
    resetEvent: (id: string) => mutate(() => userStore.reset(id)),
    refresh: () => {
      void syncNow()
      return refresh()
    },
    onSyncTargetChanged,
    start,
    stop,
    isRunning: () => running,
    onUrlChanged,
    /** Resume from sleep: re-check staleness right away. */
    onResume: () => {
      void tick()
      if (running) void syncNow()
    },
  }
}

export type CoursesService = ReturnType<typeof createCoursesService>
