/**
 * "What's next" ordering for open tasks (taskbar strip + flyout). Pure.
 * Dates are local `YYYY-MM-DD` day keys, like NotionTask.date.
 */
import { shiftDate } from './dates'

export interface DatedTask {
  date: string | null
  done: boolean
}

export type DueBucket = 'overdue' | 'today' | 'tomorrow' | 'week' | 'later' | 'none'

export const DUE_BUCKET_LABELS: Record<DueBucket, string> = {
  overdue: 'En retard',
  today: 'Aujourd’hui',
  tomorrow: 'Demain',
  week: 'Cette semaine',
  later: 'Plus tard',
  none: 'Sans date',
}

/** Notion dates may carry a time (`2026-12-01T10:00:00.000+01:00`); keep the day. */
function dayOf(date: string | null): string | null {
  return date ? date.slice(0, 10) : null
}

export function dueBucket(date: string | null, todayIso: string): DueBucket {
  const day = dayOf(date)
  if (!day) return 'none'
  if (day < todayIso) return 'overdue'
  if (day === todayIso) return 'today'
  if (day === shiftDate(todayIso, 1)) return 'tomorrow'
  if (day <= shiftDate(todayIso, 6)) return 'week'
  return 'later'
}

/** Open tasks: dated ones by day (overdue first), then undated, stable otherwise. */
export function sortUpcoming<T extends DatedTask>(tasks: T[]): T[] {
  return tasks
    .map((task, index) => ({ task, index, day: dayOf(task.date) }))
    .filter(({ task }) => !task.done)
    .sort((a, b) => {
      if (a.day && b.day) return a.day === b.day ? a.index - b.index : a.day < b.day ? -1 : 1
      if (a.day) return -1
      if (b.day) return 1
      return a.index - b.index
    })
    .map(({ task }) => task)
}

export function groupByDueBucket<T extends DatedTask>(
  tasks: T[],
  todayIso: string,
): { bucket: DueBucket; tasks: T[] }[] {
  const order: DueBucket[] = ['overdue', 'today', 'tomorrow', 'week', 'later', 'none']
  const map = new Map<DueBucket, T[]>()
  for (const task of sortUpcoming(tasks)) {
    const bucket = dueBucket(task.date, todayIso)
    const list = map.get(bucket)
    if (list) list.push(task)
    else map.set(bucket, [task])
  }
  return order.filter((b) => map.has(b)).map((bucket) => ({ bucket, tasks: map.get(bucket)! }))
}

/** Short due text: « En retard », « Aujourd’hui », « Demain », « jeu. », « 12 déc. ». */
export function dueLabel(date: string | null, todayIso: string): string {
  const bucket = dueBucket(date, todayIso)
  if (bucket !== 'week' && bucket !== 'later') return DUE_BUCKET_LABELS[bucket]
  const d = new Date(`${dayOf(date)}T12:00:00`)
  return bucket === 'week'
    ? d.toLocaleDateString('fr-FR', { weekday: 'long' })
    : d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })
}
