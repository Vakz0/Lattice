/**
 * Taskbar strip (placement `taskbar`): the next three things to do — the
 * upcoming course when it is close, then open tasks — drawn straight on the
 * Windows taskbar like the built-in weather button.
 * Click → Calendar · right-click → flyout · hover → longer list.
 */
import { useEffect, useMemo, useState } from 'react'
import {
  currentOrNextCourse,
  formatCourseTime,
  shortCourseTitle,
} from '../../../shared/courses'
import { dueBucket, dueLabel, sortUpcoming } from '../../../shared/upcoming'
import { toIsoDate, useTasks } from '../../hooks'
import type { CourseEvent, NotionTask } from '../../vite-env'
import { useCourses } from '../courses/useCourses'
import { IconTaskbarCheck } from './icons'

/** A course shows on the strip from this long before it starts. */
const COURSE_LEAD_MS = 75 * 60 * 1000
const CLOCK_TICK_MS = 30_000
/** Items shown side by side on the strip. */
const STRIP_ITEMS = 3
/** Tasks listed in the hover tooltip. */
const TOOLTIP_TASKS = 10

/** Taskbar height (DIP) passed by main — the window itself may be taller. */
const BAR_HEIGHT = Number(new URLSearchParams(window.location.search).get('bar')) || 48

type StripItem =
  | { kind: 'course'; course: CourseEvent; live: boolean }
  | { kind: 'task'; task: NotionTask }

export function TaskbarWidget() {
  const { tasks, loading } = useTasks()
  const courses = useCourses()
  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), CLOCK_TICK_MS)
    return () => window.clearInterval(id)
  }, [])

  const todayIso = toIsoDate(now)
  const upcoming = useMemo(() => sortUpcoming(tasks), [tasks])
  const overdue = upcoming.some((t) => dueBucket(t.date, todayIso) === 'overdue')

  const course = useMemo(() => {
    const c = currentOrNextCourse(courses.events, now)
    if (!c) return null
    const startsIn = new Date(c.start).getTime() - now.getTime()
    return startsIn <= COURSE_LEAD_MS ? c : null
  }, [courses.events, now])
  const courseLive = course ? new Date(course.start) <= now : false

  const items: StripItem[] = []
  if (course) items.push({ kind: 'course', course, live: courseLive })
  for (const task of upcoming) {
    if (items.length >= STRIP_ITEMS) break
    items.push({ kind: 'task', task })
  }
  const shownTasks = items.filter((i) => i.kind === 'task').length
  const remaining = upcoming.length - shownTasks

  const listed = upcoming.slice(0, TOOLTIP_TASKS)
  const hidden = upcoming.length - listed.length
  const tooltip = [
    course
      ? `${courseLive ? 'En cours' : 'Prochain cours'} : ${formatCourseTime(course.start)} ${course.title}${course.location ? ` · ${course.location}` : ''}\n`
      : null,
    listed.length ? `À faire (${upcoming.length})` : 'Rien à faire',
    ...listed.map((t) => `• ${t.title} (${dueLabel(t.date, todayIso).toLowerCase()})`),
    hidden > 0 ? `+ ${hidden} autre${hidden > 1 ? 's' : ''}` : null,
    '\nClic : calendrier · clic droit : panneau',
  ]
    .filter(Boolean)
    .join('\n')

  return (
    <button
      type="button"
      className="taskbar-strip"
      style={{ height: BAR_HEIGHT - 8 }}
      title={tooltip}
      onClick={() => void window.lattice.openCalendarFromTaskbar()}
      onContextMenu={(e) => {
        e.preventDefault()
        void window.lattice.toggleTaskbarFlyout()
      }}
    >
      <span className={`taskbar-strip-icon${overdue ? ' has-alert' : ''}`} aria-hidden>
        <IconTaskbarCheck />
      </span>

      {items.length ? (
        items.map((item, i) => (
          <span className="taskbar-strip-item" key={item.kind === 'task' ? item.task.id : item.course.id}>
            {i > 0 ? <span className="taskbar-strip-sep" aria-hidden /> : null}
            {item.kind === 'course' ? (
              <span className="taskbar-strip-text">
                <span className="taskbar-strip-primary">{shortCourseTitle(item.course)}</span>
                <span className="taskbar-strip-secondary is-course" data-kind={item.course.kind ?? 'other'}>
                  <span className="taskbar-strip-course-dot" />
                  {item.live ? 'Maintenant' : formatCourseTime(item.course.start)}
                  {item.course.location ? ` · ${item.course.location}` : ''}
                </span>
              </span>
            ) : (
              <span className="taskbar-strip-text">
                <span className="taskbar-strip-primary">{item.task.title}</span>
                <span
                  className={`taskbar-strip-secondary${dueBucket(item.task.date, todayIso) === 'overdue' ? ' is-alert' : ''}`}
                >
                  {dueLabel(item.task.date, todayIso)}
                  {i === items.length - 1 && remaining > 0 ? ` · +${remaining}` : ''}
                </span>
              </span>
            )}
          </span>
        ))
      ) : (
        <span className="taskbar-strip-text">
          <span className="taskbar-strip-primary">{loading ? 'Lattice' : 'Rien à faire'}</span>
          <span className="taskbar-strip-secondary">
            {loading ? 'Synchronisation…' : 'Toutes les tâches sont faites'}
          </span>
        </span>
      )}
    </button>
  )
}
