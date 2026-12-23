import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import type { Client } from '@notionhq/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { purgeExpired } from '../../shared/courseSync'
import type { CourseEvent } from '../../shared/types'
import { createNotionSync } from './notionSync'
import { createCourseUserStoreAt } from './userStore'

type Row = Record<string, any>

/** In-memory Notion: one database, `plain_text` filled like the real API. */
function fakeNotion() {
  const schema: Record<string, { type: string }> = { Name: { type: 'title' } }
  const pages = new Map<string, Row>()
  let count = 0
  let writes = 0
  /** Rows the query index does not return yet. */
  const lagging = new Set<string>()
  const echo = (props: Row) =>
    Object.fromEntries(
      Object.entries(props).map(([name, value]) => {
        const type = Object.keys(value)[0]
        const v = value[type]
        return [name, { type, [type]: Array.isArray(v) ? v.map((t) => ({ plain_text: t.text.content })) : v }]
      }),
    )
  const newId = () => `00000000-0000-0000-0000-${String(++count).padStart(12, '0')}`
  const put = (id: string, props: Row) => {
    const old = pages.get(id)
    pages.set(id, {
      id,
      archived: false,
      last_edited_time: new Date().toISOString(),
      properties: { ...old?.properties, ...echo(props) },
    })
    return pages.get(id)
  }
  const client = {
    databases: {
      retrieve: async () => ({ properties: { ...schema } }),
      update: async ({ properties }: Row) => {
        for (const [name, def] of Object.entries(properties)) schema[name] = { type: Object.keys(def as object)[0] }
      },
      query: async () => ({
        results: [...pages.values()].filter((p) => !p.archived && !lagging.has(p.id)),
        has_more: false,
      }),
    },
    pages: {
      retrieve: async ({ page_id }: Row) => pages.get(page_id),
      create: async ({ properties }: Row) => {
        writes += 1
        return put(newId(), properties)
      },
      update: async ({ page_id, properties, archived }: Row) => {
        writes += 1
        if (pages.get(page_id)?.archived) throw new Error("Can't edit block that is archived.")
        if (archived) pages.get(page_id)!.archived = true
        else put(page_id, properties)
        return pages.get(page_id)
      },
    },
  }
  return {
    client: client as unknown as Client,
    schema,
    lagging,
    writes: () => writes,
    live: () => [...pages.values()].filter((p) => !p.archived),
    /** What a person does in the Notion UI. */
    edit: (id: string, props: Row) => put(id, props),
    addRow: (props: Row) => put(newId(), props),
  }
}

const ADE: CourseEvent = {
  id: 'ADE-1',
  start: '2027-01-11T07:00:00Z',
  end: '2027-01-11T09:00:00Z',
  title: 'Physique 1',
  code: 'PH',
  kind: 'CM',
  location: 'Amphi Vannier',
  teachers: ['X'],
  note: null,
  isSlot: false,
}
const SLOT = { start: '2027-01-12T13:00:00Z', end: '2027-01-12T14:00:00Z', title: 'Révisions', kind: 'REV' }
const text = (content: string) => [{ text: { content } }]

/** Fixtures are absolute dates: freeze "now" shortly before them. */
const NOW = Date.parse('2027-01-10T12:00:00Z')

describe('notion slot sync', () => {
  let dir: string
  let notion: ReturnType<typeof fakeNotion>

  function pc(name: string, db = 'db') {
    const store = createCourseUserStoreAt(() => path.join(dir, name, 'user.json'))
    const { sync } = createNotionSync({
      store,
      stateFile: () => path.join(dir, name, 'sync.json'),
      getFeed: () => [ADE],
      writeGapMs: 0,
    })
    return { store, sync: (id = db) => sync(notion.client, id) }
  }

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: NOW })
    dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'lattice-sync-'))
    notion = fakeNotion()
  })
  afterEach(async () => {
    vi.useRealTimers()
    await fsp.rm(dir, { recursive: true, force: true })
  })

  it('shares added slots, edits and deletions, then stays quiet', async () => {
    const a = pc('a')
    const b = pc('b')
    const slot = await a.store.add({ ...SLOT, note: 'x'.repeat(4500), done: true })
    await a.store.update(ADE.id, { ...ADE, kind: 'EV' }, ADE)
    await a.sync()
    await b.sync()
    expect(b.store.get().custom).toEqual([slot])
    expect(b.store.get().edits[ADE.id]).toEqual({ kind: 'EV' })

    const writes = notion.writes()
    await a.sync()
    await b.sync()
    expect(notion.writes()).toBe(writes)

    await b.store.remove(slot.id)
    await b.store.reset(ADE.id)
    await b.sync()
    await a.sync()
    expect(a.store.get().custom).toEqual([])
    expect(a.store.get().edits[ADE.id]).toBeUndefined()
    expect(notion.live()).toHaveLength(0)
  })

  it('keeps the latest change when both PCs touched the same slot', async () => {
    const a = pc('a')
    const b = pc('b')
    const slot = await a.store.add(SLOT)
    await a.sync()
    await b.sync()
    await a.store.update(slot.id, { ...SLOT, title: 'Ancien' }, null)
    vi.setSystemTime(NOW + 1000)
    await b.store.update(slot.id, { ...SLOT, title: 'Récent' }, null)
    await b.sync()
    await a.sync()
    await b.sync()
    expect(a.store.get().custom[0].title).toBe('Récent')
    expect(b.store.get().custom[0].title).toBe('Récent')
  })

  it('merges data saved before sync existed', async () => {
    for (const [name, title] of [['a', 'A'], ['b', 'B']]) {
      await fsp.mkdir(path.join(dir, name))
      const custom = [{ ...ADE, id: `custom-${name}`, title, isCustom: true }]
      const edits = { [ADE.id]: { title } }
      await fsp.writeFile(path.join(dir, name, 'user.json'), JSON.stringify({ edits, custom }))
    }
    const a = pc('a')
    const b = pc('b')
    await a.sync()
    await b.sync()
    await a.sync()
    const titles = (p: typeof a) => p.store.get().custom.map((e) => e.title).sort()
    expect(titles(a)).toEqual(['A', 'B'])
    expect(titles(b)).toEqual(['A', 'B'])
    expect(b.store.get().edits).toEqual(a.store.get().edits)
    expect(notion.live()).toHaveLength(3)
  })

  it('applies rows added, edited and deleted by hand in Notion', async () => {
    const a = pc('a')
    const b = pc('b')
    await a.sync()
    const row = notion.addRow({
      Name: { title: text('Dentiste') },
      Horaire: { date: { start: '2027-01-13T10:00:00.000+01:00', end: null } },
    })!
    await a.sync()
    await b.sync()
    expect(b.store.get().custom).toEqual(a.store.get().custom)
    expect(b.store.get().custom[0]).toMatchObject({
      title: 'Dentiste',
      start: '2027-01-13T09:00:00Z',
      end: '2027-01-13T10:00:00Z',
    })

    notion.edit(row.id, {
      Fait: { checkbox: true },
      Horaire: { date: { start: '2027-01-13T15:00:00.000+01:00', end: null } },
    })
    await b.sync()
    await a.sync()
    expect(a.store.get().custom[0]).toMatchObject({ done: true, start: '2027-01-13T14:00:00Z', end: '2027-01-13T15:00:00Z' })

    await notion.client.pages.update({ page_id: row.id, archived: true })
    await a.sync()
    await b.sync()
    expect(a.store.get().custom).toEqual([])
    expect(b.store.get().custom).toEqual([])
    expect(notion.live()).toHaveLength(0)
  })

  it('restores an ADE course un-hidden from Notion', async () => {
    const a = pc('a')
    await a.store.remove(ADE.id)
    await a.sync()
    const [row] = notion.live()
    expect(row.properties.Name.title[0].plain_text).toBe('Physique 1')
    notion.edit(row.id, { Masqué: { checkbox: false } })
    await a.sync()
    expect(a.store.get().edits[ADE.id]).toBeUndefined()
    expect(notion.live()).toHaveLength(0)
  })

  it('does not delete or duplicate a slot missing from a stale query', async () => {
    const a = pc('a')
    const slot = await a.store.add(SLOT)
    await a.sync()
    notion.lagging.add(notion.live()[0].id)
    await a.sync()
    await a.store.update(slot.id, { ...SLOT, title: 'Modifié' }, null)
    await a.sync()
    expect(a.store.get().custom).toHaveLength(1)
    expect(notion.live()).toHaveLength(1)
    expect(notion.live()[0].properties.Name.title[0].plain_text).toBe('Modifié')
  })

  it('keeps one row when two PCs created the same one', async () => {
    const a = pc('a')
    const b = pc('b')
    await a.store.remove(ADE.id)
    await a.sync()
    notion.lagging.add(notion.live()[0].id)
    await b.store.remove(ADE.id)
    await b.sync()
    expect(notion.live()).toHaveLength(2)
    notion.lagging.clear()
    await a.sync()
    await b.sync()
    expect(notion.live()).toHaveLength(1)
    expect(a.store.get().edits[ADE.id]).toEqual({ hidden: true })
    expect(b.store.get().edits[ADE.id]).toEqual({ hidden: true })
  })

  it('never loses local slots when moving to an empty database', async () => {
    const a = pc('a')
    await a.store.add(SLOT)
    await a.sync()
    notion = fakeNotion()
    await a.sync('other-db')
    expect(a.store.get().custom).toHaveLength(1)
    expect(notion.live()).toHaveLength(1)
  })

  it('deletes slots older than two weeks here and in Notion, for good', async () => {
    const a = pc('a')
    const b = pc('b')
    const old = await a.store.add(SLOT)
    const kept = await a.store.add({ ...SLOT, start: '2027-01-20T13:00:00Z', end: '2027-01-20T14:00:00Z' })
    await a.store.update(ADE.id, { ...ADE, kind: 'EV' }, ADE)
    await a.sync()
    await b.sync()

    vi.setSystemTime(Date.parse('2027-01-26T13:00:00Z')) // SLOT: 13 d 23 h, ADE: 15 d
    await a.sync()
    expect(a.store.get().custom.map((e) => e.id).sort()).toEqual([old.id, kept.id].sort())
    expect(a.store.get().edits[ADE.id]).toBeUndefined()

    vi.setSystemTime(Date.parse('2027-01-26T14:00:01Z'))
    for (const p of [a, b, a]) await p.sync()
    for (const p of [a, b]) {
      expect(p.store.get().custom.map((e) => e.id)).toEqual([kept.id])
      expect(p.store.get().edits[ADE.id]).toBeUndefined()
    }
    expect(notion.live()).toHaveLength(1)
  })

  it('keeps an old slot that was just moved to a later date', async () => {
    const a = pc('a')
    const slot = await a.store.add(SLOT)
    await a.sync()
    vi.setSystemTime(Date.parse('2027-02-10T00:00:00Z'))
    await a.store.update(slot.id, { ...SLOT, start: '2027-02-12T13:00:00Z', end: '2027-02-12T14:00:00Z' }, null)
    await a.sync()
    expect(a.store.get().custom).toHaveLength(1)
    expect(notion.live()).toHaveLength(1)
  })

  it('purges old slots without Notion', async () => {
    const { store } = pc('a')
    await store.add(SLOT)
    await store.remove(ADE.id)
    const purge = () => store.merge((d) => ({ changed: purgeExpired(d, [ADE]), result: null }))
    await purge()
    expect(store.get().custom).toHaveLength(1)
    vi.setSystemTime(Date.parse('2027-02-10T00:00:00Z'))
    await purge()
    expect(store.get()).toMatchObject({ custom: [], edits: {}, stamps: {} })
  })

  it('refuses a database already used for something else', async () => {
    notion.addRow({ Name: { title: text('Une tâche') } })
    await expect(pc('a').sync()).rejects.toThrow('base vide')
    expect(Object.keys(notion.schema)).toEqual(['Name'])
  })

  it('stops instead of treating an unreadable file as empty', async () => {
    await fsp.mkdir(path.join(dir, 'a'))
    await fsp.writeFile(path.join(dir, 'a', 'user.json'), '{"edits":')
    await expect(pc('a').sync()).rejects.toThrow()
    expect(await fsp.readFile(path.join(dir, 'a', 'user.json'), 'utf8')).toBe('{"edits":')
  })
})
