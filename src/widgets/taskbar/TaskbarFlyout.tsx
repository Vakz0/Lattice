/**
 * Flyout opened from the taskbar strip: today's (or the next) courses, then
 * open tasks grouped by due date. Hides on blur / Escape (main process).
 * This window is not a registered widget, so it misses `tasks-updated`
 * pushes — it re-reads the cache each time it is shown.
 */
import { useEffect, useMemo, useState } from 'react'
import { courseDayKey } from '../../../shared/courses'
import { DUE_BUCKET_LABELS, groupByDueBucket } from '../../../shared/upcoming'
import { toIsoDate, useTasks } from '../../hooks'
import type { CourseEvent, NotionTask } from '../../vite-env'
import { CourseChip } from '../courses/CourseChip'
import { useCourses } from '../courses/useCourses'
import { TaskCard } from '../TaskCard'
import { TaskDetailPanel } from '../TaskDetailPanel'

function longDate(d: Date): string {
  const s = d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })
  return s.charAt(0).toUpperCase() + s.slice(1)
}

/** Remaining courses today, else the next day that has some. */
function coursesToShow(events: CourseEvent[], now: Date): { label: string; list: CourseEvent[] } | null {
  const nowIso = now.toISOString()
  const todayKey = toIsoDate(now)
  const today = events.filter((e) => courseDayKey(e.start) === todayKey && e.end > nowIso)
  if (today.length) return { label: 'Cours aujourd’hui', list: today }

  const next = events.find((e) => e.start > nowIso)
  if (!next) return null
  const key = courseDayKey(next.start)
  const tomorrow = new Date(now)
  tomorrow.setDate(tomorrow.getDate() + 1)
  const label =
    key === toIsoDate(tomorrow)
      ? 'Cours demain'
      : `Cours ${new Date(next.start).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'short' })}`
  return { label, list: events.filter((e) => courseDayKey(e.start) === key) }
}

export function TaskbarFlyout() {
  const { tasks, loading, error, config, refresh, reload } = useTasks()
  const courses = useCourses()
  const [selected, setSelected] = useState<NotionTask | null>(null)
  const [now, setNow] = useState(() => new Date())
  const [syncing, setSyncing] = useState(false)

  useEffect(
    () =>
      window.lattice.onTaskbarFlyoutShown(() => {
        setNow(new Date())
        setSelected(null)
        void reload()
      }),
    // Subscribe once; `reload` only reads the main-process cache.
    [],
  )

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (selected) setSelected(null)
      else void window.lattice.hideTaskbarFlyout()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selected])

  useEffect(() => {
    if (!selected) return
    const next = tasks.find((t) => t.id === selected.id)
    if (!next) setSelected(null)
    else if (next !== selected) setSelected(next)
  }, [tasks, selected])

  const todayIso = toIsoDate(now)
  const groups = useMemo(() => groupByDueBucket(tasks, todayIso), [tasks, todayIso])
  const courseBlock = useMemo(() => coursesToShow(courses.events, now), [courses.events, now])
  const openCount = groups.reduce((n, g) => n + g.tasks.length, 0)

  async function syncAll() {
    setSyncing(true)
    try {
      await Promise.all([
        refresh(),
        courses.configured ? window.lattice.refreshCourses() : Promise.resolve(),
      ])
    } finally {
      setSyncing(false)
    }
  }

  if (selected) {
    return (
      <div className="widget-shell taskbar-flyout">
        <TaskDetailPanel task={selected} onBack={() => setSelected(null)} onTaskUpdated={setSelected} />
      </div>
    )
  }

  return (
    <div className="widget-shell cal-shell taskbar-flyout">
      <div className="widget-header cal-header">
        <div className="taskbar-flyout-heading">
          <h1 className="cal-title">{longDate(now)}</h1>
          <span className="taskbar-flyout-sub">
            {openCount} tâche{openCount > 1 ? 's' : ''} ouverte{openCount > 1 ? 's' : ''}
            {config?.demoMode ? ' · démo' : ''}
          </span>
        </div>
        <div className="header-actions">
          <button
            className="icon-btn"
            type="button"
            onClick={() => void window.lattice.openCatalog({ view: 'settings' })}
            aria-label="Paramètres"
            title="Paramètres"
          >
            ⚙
          </button>
          <button
            className={`icon-btn${syncing ? ' is-spinning' : ''}`}
            type="button"
            onClick={() => void syncAll()}
            aria-label="Rafraîchir"
            title="Rafraîchir Notion et l’emploi du temps"
          >
            ↻
          </button>
        </div>
      </div>

      {error ? <div className="error-banner">{error}</div> : null}
      {courses.error ? (
        <div className="error-banner">Emploi du temps : {courses.error}</div>
      ) : null}

      <div className="tasks-body taskbar-flyout-body">
        {courseBlock ? (
          <section className="taskbar-flyout-section">
            <h2 className="taskbar-flyout-label">{courseBlock.label}</h2>
            <div className="taskbar-flyout-courses">
              {courseBlock.list.map((event) => (
                <CourseChip key={event.id} event={event} now={now.toISOString()} />
              ))}
            </div>
          </section>
        ) : null}

        {loading && !tasks.length
          ? Array.from({ length: 4 }, (_, i) => (
              <span className="skeleton cal-card-skeleton" key={`skeleton-${i}`} aria-hidden />
            ))
          : null}

        {!loading && !openCount ? <div className="empty-state">Aucune tâche ouverte</div> : null}

        {groups.map(({ bucket, tasks: list }) => (
          <section className="taskbar-flyout-section" key={bucket}>
            <h2 className={`taskbar-flyout-label${bucket === 'overdue' ? ' is-alert' : ''}`}>
              {DUE_BUCKET_LABELS[bucket]} · {list.length}
            </h2>
            {list.map((task) => (
              <TaskCard key={task.id} task={task} isStatic onOpen={setSelected}>
                {task.sourceLabel ? (
                  <span className="tasks-meta">
                    <span className="tasks-source">{task.sourceLabel}</span>
                  </span>
                ) : null}
              </TaskCard>
            ))}
          </section>
        ))}
      </div>
    </div>
  )
}
