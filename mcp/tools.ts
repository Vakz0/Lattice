/** MCP tool definitions + handlers. Terse text in, terse text out. */
import { applyCourseUserData, courseDayKey, formatCourseTime } from '../shared/courses'
import type { CourseEvent, CourseEventInput, NotionTask } from '../shared/types'
import { addTaskHours, createTask, updateTaskField } from '../electron/notion/write'
import {
  findSlot,
  findTask,
  getTasks,
  invalidateTasks,
  loadConfig,
  loadTimetable,
  resolveTaskId,
  slotShortId,
  taskShortId,
} from './data'

type Args = Record<string, unknown>

const DATE = { type: 'string', description: 'YYYY-MM-DD' }
const HM = { type: 'string', description: 'HH:MM (local)' }

export const TOOLS = [
  {
    name: 'agenda',
    description:
      'Emploi du temps (cours + créneaux perso) sur une période, jour par jour. Avec free=true, ajoute les plages libres de chaque jour.',
    inputSchema: {
      type: 'object',
      properties: {
        from: { ...DATE, description: 'Début (défaut : aujourd’hui)' },
        to: { ...DATE, description: 'Fin incluse (défaut : from+6 j, max 31 j)' },
        free: { type: 'boolean', description: 'Lister les plages libres' },
        dayStart: { ...HM, description: 'Début de journée pour les plages libres (défaut 08:00)' },
        dayEnd: { ...HM, description: 'Fin de journée (défaut 22:00)' },
        minFree: { type: 'number', description: 'Durée libre minimale en minutes (défaut 30)' },
      },
    },
  },
  {
    name: 'tasks',
    description: 'Tâches Notion (non terminées par défaut). Filtre texte et dates optionnels.',
    inputSchema: {
      type: 'object',
      properties: {
        q: { type: 'string', description: 'Texte cherché dans titre/tag' },
        from: DATE,
        to: DATE,
        all: { type: 'boolean', description: 'Inclure les terminées' },
      },
    },
  },
  {
    name: 'save_slots',
    description:
      'Crée / modifie / supprime des créneaux en un appel. Sans id = création (date, start, end, title requis). Avec id = modification des seuls champs donnés. del=true supprime (un cours ADE est masqué). done=true marque la séance faite.',
    inputSchema: {
      type: 'object',
      properties: {
        slots: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string', description: 'Id court du créneau' },
              del: { type: 'boolean' },
              date: DATE,
              start: HM,
              end: HM,
              title: { type: 'string' },
              kind: { type: 'string', description: 'REV (révision), CM, TD, TP, EV, PR… ou vide' },
              note: { type: 'string', description: 'Contenu / consignes de la séance' },
              task: { type: 'string', description: 'Tâche liée (t:xxxxxxxx), "" pour délier' },
              done: { type: 'boolean' },
            },
          },
        },
      },
      required: ['slots'],
    },
  },
  {
    name: 'save_tasks',
    description:
      'Crée / modifie des tâches Notion en un appel. Sans id = création (title, date requis). Champs absents = inchangés.',
    inputSchema: {
      type: 'object',
      properties: {
        tasks: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string', description: 't:xxxxxxxx' },
              title: { type: 'string' },
              date: DATE,
              done: { type: 'boolean' },
              tag: { type: 'string' },
              importance: { type: 'string' },
              urgency: { type: 'string' },
              desc: { type: 'string', description: 'Description (remplace)' },
              addHours: { type: 'number', description: 'Heures travaillées à ajouter' },
            },
          },
        },
      },
      required: ['tasks'],
    },
  },
  {
    name: 'progress',
    description:
      'Suivi des séances de révision (kind REV) par tâche : faites, manquées (passées non faites), à venir, + heures Notion et échéance.',
    inputSchema: {
      type: 'object',
      properties: {
        task: { type: 'string', description: 'Limiter à une tâche (t:xxxxxxxx)' },
        from: { ...DATE, description: 'Défaut : aujourd’hui − 14 j' },
        to: { ...DATE, description: 'Défaut : aujourd’hui + 21 j' },
      },
    },
  },
]

// ── Helpers ──────────────────────────────────────────────────────────────

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/
const HM_RE = /^([01]?\d|2[0-3]):([0-5]\d)$/

function str(v: unknown): string | undefined {
  return typeof v === 'string' ? v : undefined
}

function day(v: unknown, fallback: string): string {
  const s = str(v)?.trim()
  if (!s) return fallback
  if (!DAY_RE.test(s)) throw new Error(`Date invalide « ${s} » (YYYY-MM-DD).`)
  return s
}

function addDays(key: string, n: number): string {
  const d = new Date(`${key}T12:00:00`)
  d.setDate(d.getDate() + n)
  return courseDayKey(d.toISOString())
}

const today = () => courseDayKey(new Date().toISOString())

function minutes(hm: string): number {
  const m = HM_RE.exec(hm.trim())
  if (!m) throw new Error(`Heure invalide « ${hm} » (HH:MM).`)
  return Number(m[1]) * 60 + Number(m[2])
}

function isoAt(date: string, hm: string): string {
  minutes(hm)
  return new Date(`${date}T${hm.trim().padStart(5, '0')}:00`).toISOString()
}

const hm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`

function localMin(iso: string): number {
  const d = new Date(iso)
  return d.getHours() * 60 + d.getMinutes()
}

function dur(min: number): string {
  const h = Math.floor(min / 60)
  const m = Math.round(min % 60)
  return h ? (m ? `${h}h${String(m).padStart(2, '0')}` : `${h}h`) : `${m}m`
}

function dayLabel(key: string): string {
  const d = new Date(`${key}T12:00:00`)
  const wd = d.toLocaleDateString('fr-FR', { weekday: 'short' }).replace('.', '')
  return `${wd} ${key.slice(8)}/${key.slice(5, 7)}`
}

function clip(s: string | null | undefined, n: number): string {
  if (!s) return ''
  const one = s.replace(/\s+/g, ' ').trim()
  return one.length > n ? `${one.slice(0, n - 1)}…` : one
}

function slotLine(e: CourseEvent, withDay = false): string {
  const parts = [
    `${withDay ? `${dayLabel(courseDayKey(e.start))} ` : ''}${formatCourseTime(e.start)}-${formatCourseTime(e.end)}`,
    e.kind && e.kind !== 'EDT' ? e.kind : null,
    e.title,
    e.location ? `@${e.location}` : null,
    e.done ? '✓' : null,
    e.taskId ? `t:${taskShortId(e.taskId)}` : null,
    e.note ? `«${clip(e.note, 80)}»` : null,
    `[${slotShortId(e.id)}]${e.isCustom ? '*' : ''}`,
  ]
  return parts.filter(Boolean).join(' ')
}

function inRange(e: CourseEvent, from: string, to: string): boolean {
  const k = courseDayKey(e.start)
  return k >= from && k <= to
}

function taskLine(t: NotionTask): string {
  return [
    `t:${taskShortId(t.id)}`,
    t.date ?? '—',
    t.title,
    t.tag ? `#${t.tag}` : null,
    t.importance || t.status ? `!${t.importance ?? t.status}` : null,
    t.urgency ? `~${t.urgency}` : null,
    t.hoursWorked ? `${t.hoursWorked}h` : null,
    t.done ? '✓' : null,
    t.sourceLabel ? `(${t.sourceLabel})` : null,
  ]
    .filter(Boolean)
    .join(' ')
}

// ── Handlers ─────────────────────────────────────────────────────────────

async function agenda(a: Args): Promise<string> {
  const from = day(a.from, today())
  const to = day(a.to, addDays(from, 6))
  if (to < from || to > addDays(from, 31)) throw new Error('Période invalide (max 31 jours).')
  const { events, fetchedAt } = await loadTimetable()
  const dayStart = minutes(str(a.dayStart) ?? '08:00')
  const dayEnd = minutes(str(a.dayEnd) ?? '22:00')
  const minFree = typeof a.minFree === 'number' ? a.minFree : 30

  const lines = [
    `Agenda ${from}→${to}${fetchedAt ? ` (ADE ${fetchedAt.slice(0, 10)})` : ' (pas de cache ADE)'} · * = perso`,
  ]
  for (let k = from; k <= to; k = addDays(k, 1)) {
    const dayEvents = events.filter((e) => courseDayKey(e.start) === k)
    if (!dayEvents.length && !a.free) continue
    lines.push(dayLabel(k))
    for (const e of dayEvents) lines.push(` ${slotLine(e)}`)
    if (a.free) {
      const gaps: string[] = []
      let cursor = dayStart
      for (const e of dayEvents) {
        const s = localMin(e.start)
        const en = courseDayKey(e.end) === k ? localMin(e.end) : 24 * 60
        const gapEnd = Math.min(s, dayEnd)
        if (gapEnd - cursor >= minFree) gaps.push(`${hm(cursor)}-${hm(gapEnd)}`)
        cursor = Math.max(cursor, en)
        if (cursor >= dayEnd) break
      }
      if (dayEnd - cursor >= minFree) gaps.push(`${hm(cursor)}-${hm(dayEnd)}`)
      lines.push(` libre ${gaps.length ? gaps.join(' ') : '—'}`)
    }
  }
  if (lines.length === 1) lines.push('(rien)')
  return lines.join('\n')
}

async function tasks(a: Args): Promise<string> {
  const q = str(a.q)?.toLowerCase().trim()
  const from = str(a.from)
  const to = str(a.to)
  const list = (await getTasks(Boolean(a.all))).filter((t) => {
    if (q && !`${t.title} ${t.tag ?? ''}`.toLowerCase().includes(q)) return false
    if (from && (!t.date || t.date.slice(0, 10) < from)) return false
    if (to && (!t.date || t.date.slice(0, 10) > to)) return false
    return true
  })
  if (!list.length) return 'Aucune tâche.'
  return list.map(taskLine).join('\n')
}

async function saveSlots(a: Args): Promise<string> {
  const items = Array.isArray(a.slots) ? (a.slots as Args[]) : []
  if (!items.length) throw new Error('slots vide.')
  const { store, feed } = await loadTimetable()
  const merged = () => applyCourseUserData(feed, store.get())
  const knownTaskIds = merged()
    .map((e) => e.taskId)
    .filter((id): id is string => Boolean(id))
  const out: string[] = []

  for (const [i, it] of items.entries()) {
    try {
      const ref = str(it.id)
      const current = ref ? findSlot(merged(), ref) : null
      if (current && it.del) {
        await store.remove(current.id)
        out.push(`- [${slotShortId(current.id)}] ${current.title}${current.isCustom ? '' : ' (cours masqué)'}`)
        continue
      }
      let taskId: string | null | undefined
      if (typeof it.task === 'string') taskId = it.task.trim() ? await resolveTaskId(it.task, knownTaskIds) : null

      const date = str(it.date) ?? (current ? courseDayKey(current.start) : undefined)
      const start = str(it.start) ?? (current ? formatCourseTime(current.start) : undefined)
      const end = str(it.end) ?? (current ? formatCourseTime(current.end) : undefined)
      const title = str(it.title) ?? current?.title
      if (!date || !start || !end || !title?.trim()) throw new Error('date, start, end et title requis pour créer.')
      if (!DAY_RE.test(date)) throw new Error(`Date invalide « ${date} ».`)
      if (minutes(end) <= minutes(start)) throw new Error('end doit être après start.')

      const input: CourseEventInput = {
        title,
        start: isoAt(date, start),
        end: isoAt(date, end),
        kind: 'kind' in it ? str(it.kind) || null : (current?.kind ?? null),
        location: current?.location ?? null,
        note: 'note' in it ? str(it.note) || null : (current?.note ?? null),
        taskId: taskId !== undefined ? taskId : (current?.taskId ?? null),
        done: typeof it.done === 'boolean' ? it.done : Boolean(current?.done),
      }

      let saved: CourseEvent
      if (current) {
        const original = current.isCustom ? null : (feed.find((e) => e.id === current.id) ?? null)
        if (!(await store.update(current.id, input, original))) throw new Error('modification impossible.')
        saved = findSlot(merged(), current.id)
      } else {
        saved = await store.add(input)
      }
      if (input.taskId) knownTaskIds.push(input.taskId)
      const [s0, s1] = [Date.parse(saved.start), Date.parse(saved.end)]
      const clash = merged().find(
        (e) => e.id !== saved.id && Date.parse(e.start) < s1 && s0 < Date.parse(e.end),
      )
      out.push(
        `${current ? '~' : '+'} ${slotLine(saved, true)}${clash ? ` ⚠ chevauche ${formatCourseTime(clash.start)} ${clash.title}` : ''}`,
      )
    } catch (err) {
      out.push(`#${i + 1} ✗ ${err instanceof Error ? err.message : String(err)}`)
    }
  }
  return out.join('\n')
}

async function saveTasks(a: Args): Promise<string> {
  const items = Array.isArray(a.tasks) ? (a.tasks as Args[]) : []
  if (!items.length) throw new Error('tasks vide.')
  const config = await loadConfig()
  const out: string[] = []

  for (const [i, it] of items.entries()) {
    try {
      let task: NotionTask
      let created = false
      if (str(it.id)) {
        task = await findTask(str(it.id)!)
      } else {
        const title = str(it.title)
        const date = str(it.date)
        if (!title || !date) throw new Error('title et date requis pour créer.')
        const res = await createTask(config, { title, date })
        if (!res.ok || !res.task) throw new Error(res.message ?? 'création impossible.')
        task = res.task
        created = true
      }
      const map = task.propertyMap
      const fields: [string | undefined, unknown][] = [
        [created ? undefined : map.title, it.title],
        [created ? undefined : map.date, it.date],
        ['__done__', it.done],
        [map.tag, it.tag],
        [map.status, it.importance],
        [map.urgency, it.urgency],
        [map.description || '__page_body__', it.desc],
      ]
      for (const [prop, value] of fields) {
        if (!prop || value === undefined) continue
        const res = await updateTaskField(
          config,
          { pageId: task.id, databaseId: task.databaseId, propertyName: prop, value: value as string | boolean },
          task,
        )
        if (!res.ok || !res.task) throw new Error(res.message ?? `échec sur ${prop}.`)
        task = res.task
      }
      if (typeof it.addHours === 'number' && it.addHours > 0) {
        const res = await addTaskHours(config, { pageId: task.id, databaseId: task.databaseId, hours: it.addHours }, task)
        if (!res.ok) throw new Error(res.message ?? 'ajout d’heures impossible.')
        if (res.task) task = res.task
      }
      out.push(`${created ? '+' : '~'} ${taskLine(task)}`)
    } catch (err) {
      out.push(`#${i + 1} ✗ ${err instanceof Error ? err.message : String(err)}`)
    }
  }
  invalidateTasks()
  return out.join('\n')
}

async function progress(a: Args): Promise<string> {
  const from = day(a.from, addDays(today(), -14))
  const to = day(a.to, addDays(today(), 21))
  const { events } = await loadTimetable()
  const only = str(a.task) ? await resolveTaskId(str(a.task)!, events.map((e) => e.taskId ?? '').filter(Boolean)) : null
  const now = new Date().toISOString()

  const sessions = events.filter(
    (e) => inRange(e, from, to) && (e.kind === 'REV' || e.done) && (!only || e.taskId === only),
  )
  if (!sessions.length) return `Aucune séance REV ${from}→${to}.`

  let titles = new Map<string, NotionTask>()
  try {
    titles = new Map((await getTasks(true)).map((t) => [t.id, t]))
  } catch {
    // Notion unreachable: ids only.
  }

  type Agg = { done: number; doneN: number; missed: number; missedN: number; todo: number; todoN: number }
  const byTask = new Map<string, Agg>()
  const missed: CourseEvent[] = []
  const upcoming: CourseEvent[] = []
  for (const e of sessions) {
    const key = e.taskId ?? '—'
    const agg = byTask.get(key) ?? { done: 0, doneN: 0, missed: 0, missedN: 0, todo: 0, todoN: 0 }
    const min = (new Date(e.end).getTime() - new Date(e.start).getTime()) / 60_000
    if (e.done) {
      agg.done += min
      agg.doneN += 1
    } else if (e.end <= now) {
      agg.missed += min
      agg.missedN += 1
      missed.push(e)
    } else {
      agg.todo += min
      agg.todoN += 1
      upcoming.push(e)
    }
    byTask.set(key, agg)
  }

  const lines = [`Suivi ${from}→${to}`]
  for (const [id, g] of byTask) {
    const t = titles.get(id)
    const head = id === '—' ? 'Sans tâche (REV)' : `t:${taskShortId(id)} ${t?.title ?? ''}${t?.date ? ` (${t.date.slice(0, 10)})` : ''}`
    lines.push(
      `${head} — fait ${g.doneN}(${dur(g.done)}) · manqué ${g.missedN}(${dur(g.missed)}) · à venir ${g.todoN}(${dur(g.todo)})${t?.hoursWorked ? ` · Notion ${t.hoursWorked}h` : ''}${t?.done ? ' · tâche ✓' : ''}`,
    )
  }
  if (missed.length) {
    lines.push('Manqués :')
    for (const e of missed) lines.push(` ${slotLine(e, true)}`)
  }
  if (upcoming.length) {
    lines.push('À venir :')
    for (const e of upcoming.slice(0, 15)) lines.push(` ${slotLine(e, true)}`)
    if (upcoming.length > 15) lines.push(` … +${upcoming.length - 15}`)
  }
  return lines.join('\n')
}

const HANDLERS: Record<string, (a: Args) => Promise<string>> = {
  agenda,
  tasks,
  save_slots: saveSlots,
  save_tasks: saveTasks,
  progress,
}

export async function handleTool(name: string, args: Args): Promise<string> {
  const fn = HANDLERS[name]
  if (!fn) throw new Error(`Outil inconnu : ${name}`)
  return fn(args)
}
