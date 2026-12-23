/**
 * Syncs the slot store with a Notion database (see `shared/courseSync.ts`).
 * No Electron import, client injected: two PCs can be simulated in tests.
 */
import fsp from 'node:fs/promises'
import path from 'node:path'
import type { Client } from '@notionhq/client'
import {
  SYNC_COLUMNS,
  applyEntry,
  columnsFor,
  entryOf,
  forgetEntry,
  parseRemoteSlot,
  planCourseSync,
  stampOf,
  toNotionProperties,
  type SyncedSlots,
} from '../../shared/courseSync'
import type { CourseEvent } from '../../shared/types'
import type { CourseUserStore } from './userStore'

/** Notion allows about 3 requests per second. */
const WRITE_GAP_MS = 350

interface SyncState {
  databaseId: string
  synced: SyncedSlots
}

export interface NotionSyncDeps {
  store: CourseUserStore
  stateFile: () => string
  getFeed: () => CourseEvent[]
  writeGapMs?: number
}

type PageProps = Parameters<Client['pages']['create']>[0]['properties']

/** Checks the database, adding the missing columns. Returns its title column. */
async function prepareDatabase(client: Client, databaseId: string): Promise<string> {
  const db = await client.databases.retrieve({ database_id: databaseId })
  const props = db.properties as Record<string, { type: string }>
  const titleProp = Object.keys(props).find((name) => props[name].type === 'title')
  if (!titleProp) throw new Error('Base Notion sans colonne de titre.')

  const missing: Record<string, Record<string, unknown>> = {}
  for (const { name, type } of Object.values(SYNC_COLUMNS)) {
    if (!Object.hasOwn(props, name)) missing[name] = { [type]: {} }
    else if (props[name].type !== type) {
      throw new Error(`La colonne « ${name} » de la base Notion doit être de type ${type}.`)
    }
  }
  if (!Object.keys(missing).length) return titleProp

  if (SYNC_COLUMNS.data.name in missing) {
    // First use: never take over a database that already holds something else.
    const first = await client.databases.query({ database_id: databaseId, page_size: 1 })
    if (first.results.length) {
      throw new Error('Cette base Notion contient déjà des pages : créez une base vide pour les créneaux.')
    }
  }
  await client.databases.update({
    database_id: databaseId,
    properties: missing as Parameters<Client['databases']['update']>[0]['properties'],
  })
  return titleProp
}

async function queryRows(client: Client, databaseId: string): Promise<Record<string, unknown>[]> {
  const rows: Record<string, unknown>[] = []
  let cursor: string | undefined
  do {
    const res = await client.databases.query({ database_id: databaseId, start_cursor: cursor, page_size: 100 })
    for (const page of res.results) {
      if ('properties' in page) rows.push(page as unknown as Record<string, unknown>)
    }
    cursor = res.has_more ? (res.next_cursor ?? undefined) : undefined
  } while (cursor)
  return rows
}

async function isTrashed(client: Client, pageId: string): Promise<boolean> {
  const page = await client.pages.retrieve({ page_id: pageId })
  const flags = page as { archived?: boolean; in_trash?: boolean }
  return Boolean(flags.archived || flags.in_trash)
}

export function createNotionSync(deps: NotionSyncDeps) {
  const gap = () => new Promise((resolve) => setTimeout(resolve, deps.writeGapMs ?? WRITE_GAP_MS))

  async function readState(databaseId: string): Promise<SyncState> {
    const synced = Object.create(null) as SyncedSlots
    try {
      const raw = JSON.parse(await fsp.readFile(deps.stateFile(), 'utf8')) as Partial<SyncState>
      // Another database: nothing in it is known yet (and nothing was "deleted").
      if (raw.databaseId === databaseId) Object.assign(synced, raw.synced)
    } catch {
      // First sync.
    }
    return { databaseId, synced }
  }

  async function writeState(state: SyncState): Promise<void> {
    const file = deps.stateFile()
    await fsp.mkdir(path.dirname(file), { recursive: true })
    await fsp.writeFile(`${file}.tmp`, JSON.stringify(state), 'utf8')
    await fsp.rename(`${file}.tmp`, file)
  }

  /** One full pass. Safe to interrupt: whatever is left is redone next time. */
  async function sync(client: Client, databaseId: string): Promise<void> {
    const titleProp = await prepareDatabase(client, databaseId)
    const rows = (await queryRows(client, databaseId)).flatMap((page) => parseRemoteSlot(page) ?? [])
    const state = await readState(databaseId)
    const { synced } = state

    const plan = await deps.store.merge((data) => {
      const result = planCourseSync(data, synced, rows)
      for (const row of result.pull) applyEntry(data, row.id, row.entry, row.at)
      for (const id of result.expired) forgetEntry(data, id)
      return { changed: result.pull.length + result.expired.length > 0, result }
    })
    for (const { id, pageId, at } of plan.inSync) synced[id] = { page: pageId, at }

    const push = async (id: string, pageId: string | null, prior: (typeof plan.push)[number]['prior']) => {
      const data = deps.store.get()
      const entry = entryOf(data, id)
      if (!entry) return // Deleted meanwhile: handled by the next pass.
      const at = stampOf(data, id)
      const shown = columnsFor(entry, deps.getFeed().find((e) => e.id === id) ?? prior)
      const properties = toNotionProperties(titleProp, id, at, entry, shown) as PageProps
      const page = pageId
        ? await client.pages.update({ page_id: pageId, properties })
        : await client.pages.create({ parent: { database_id: databaseId }, properties })
      synced[id] = { page: page.id, at }
      await gap()
    }

    try {
      for (const { id, pageId, at } of plan.check) {
        if (await isTrashed(client, pageId)) {
          const deleted = await deps.store.merge((data) => {
            // Changed here since: the slot is still wanted, put it back.
            if (stampOf(data, id) > at) return { changed: false, result: false }
            applyEntry(data, id, null, at)
            return { changed: true, result: true }
          })
          delete synced[id]
          if (!deleted) await push(id, null, null)
        } else if (stampOf(deps.store.get(), id) > at) {
          await push(id, pageId, null)
        }
      }
      for (const { id, pageId, prior } of plan.push) await push(id, pageId, prior)
      for (const { id, pageId } of plan.trash) {
        // The query index can lag behind: the row may already be in the trash.
        if (!(await isTrashed(client, pageId))) await client.pages.update({ page_id: pageId, archived: true })
        if (synced[id]?.page === pageId) delete synced[id]
        await gap()
      }
    } finally {
      await writeState(state)
    }
  }

  return { sync }
}
