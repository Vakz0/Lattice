import { useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import {
  courseKindLabel,
  formatCourseHour,
  layoutDayTimeline,
  shortCourseTitle,
} from '../../../shared/courses'
import type { CourseEvent, NotionTask } from '../../vite-env'
import { courseTooltip } from '../courses/CourseChip'

/** Drag selection snaps to quarter hours. */
const SNAP_MIN = 15
/** A plain click (no drag) proposes a one-hour slot. */
const DEFAULT_SLOT_MIN = 60

/**
 * One day of the week view as a vertical timeline (like ADE): sessions are
 * positioned by their real hours, so free slots show as empty space.
 * Faint lines mark each hour; there is no hour axis on purpose.
 * Drag on empty space → new slot; click a session → edit it.
 */
export function DayTimeline({
  courses,
  startHour,
  endHour,
  nowIso,
  isToday,
  tasksById,
  onEditCourse,
  onCreateRange,
  onOpenTask,
}: {
  courses: CourseEvent[]
  startHour: number
  endHour: number
  nowIso: string
  isToday: boolean
  tasksById: Map<string, NotionTask>
  onEditCourse: (event: CourseEvent) => void
  onCreateRange: (startMin: number, endMin: number) => void
  onOpenTask: (task: NotionTask) => void
}) {
  const blocks = useMemo(
    () => layoutDayTimeline(courses, startHour, endHour),
    [courses, startHour, endHour],
  )
  const hours = endHour - startHour
  const spanMin = hours * 60
  const rootRef = useRef<HTMLDivElement | null>(null)
  const [drag, setDrag] = useState<{ anchor: number; current: number } | null>(null)

  /** Pointer Y → minutes since midnight, snapped. */
  function minuteAt(clientY: number): number {
    const el = rootRef.current
    if (!el) return startHour * 60
    const rect = el.getBoundingClientRect()
    const ratio = Math.min(1, Math.max(0, (clientY - rect.top) / rect.height))
    const raw = startHour * 60 + ratio * spanMin
    return Math.round(raw / SNAP_MIN) * SNAP_MIN
  }

  function onPointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (e.button !== 0 || e.target !== e.currentTarget) return
    e.currentTarget.setPointerCapture(e.pointerId)
    const m = Math.floor(minuteAt(e.clientY) / SNAP_MIN) * SNAP_MIN
    setDrag({ anchor: m, current: m })
  }

  function onPointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    if (!drag) return
    setDrag({ ...drag, current: minuteAt(e.clientY) })
  }

  function onPointerUp() {
    if (!drag) return
    let from = Math.min(drag.anchor, drag.current)
    let to = Math.max(drag.anchor, drag.current)
    if (to - from < SNAP_MIN) {
      from = drag.anchor
      to = Math.min(24 * 60, from + DEFAULT_SLOT_MIN)
    }
    setDrag(null)
    onCreateRange(from, to)
  }

  let nowTop: number | null = null
  if (isToday) {
    const now = new Date(nowIso)
    const minutes = now.getHours() * 60 + now.getMinutes() - startHour * 60
    if (minutes >= 0 && minutes <= spanMin) nowTop = (minutes / spanMin) * 100
  }

  const selection = drag
    ? {
        from: Math.min(drag.anchor, drag.current),
        to: Math.max(drag.anchor, drag.current, Math.min(drag.anchor, drag.current) + SNAP_MIN),
      }
    : null

  return (
    <div
      ref={rootRef}
      className="cal-timeline no-drag"
      style={{ ['--tl-hours' as string]: hours }}
      title="Glisser pour ajouter un créneau"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => setDrag(null)}
    >
      {blocks.map(({ event, top, height, lane, lanes }) => {
        const live = event.start <= nowIso && nowIso < event.end
        const past = event.end <= nowIso
        const kind = courseKindLabel(event.kind)
        const meta = [kind, event.location].filter(Boolean).join(' · ')
        const task = event.taskId ? tasksById.get(event.taskId) : undefined
        return (
          <div
            key={event.id}
            className={`course-block${event.isSlot ? ' is-slot' : ''}${live ? ' is-live' : ''}${past ? ' is-past' : ''}${event.isCustom ? ' is-custom' : ''}${event.done ? ' is-done' : ''}`}
            data-kind={event.kind ?? 'other'}
            title={`${courseTooltip(event)}${task ? `\nTâche : ${task.title}` : ''}\n\nClic : modifier`}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => onEditCourse(event)}
            style={{
              top: `${top}%`,
              height: `${height}%`,
              left: `${(lane / lanes) * 100}%`,
              width: `${100 / lanes}%`,
            }}
          >
            {/* Lines shown according to the block's real height (container queries in calendar.css). */}
            <div className="course-block-inner">
            <span className="course-block-title">
              {event.done ? <span className="course-block-done" aria-label="faite">✓ </span> : null}
              {event.edited ? <span className="course-block-edited" aria-label="modifié">✎ </span> : null}
              {shortCourseTitle(event)}
            </span>
            <span className="course-block-time">
              {formatCourseHour(event.start)} – {formatCourseHour(event.end)}
            </span>
            {task ? (
              <button
                type="button"
                className="course-block-task"
                onClick={(e) => {
                  e.stopPropagation()
                  onOpenTask(task)
                }}
                title={`Ouvrir la tâche : ${task.title}`}
              >
                ↳ {task.title}
              </button>
            ) : null}
            {meta ? <span className="course-block-meta">{meta}</span> : null}
            </div>
          </div>
        )
      })}
      {selection ? (
        <div
          className="cal-timeline-selection"
          style={{
            top: `${((selection.from - startHour * 60) / spanMin) * 100}%`,
            height: `${((selection.to - selection.from) / spanMin) * 100}%`,
          }}
        >
          {formatMinutes(selection.from)} – {formatMinutes(selection.to)}
        </div>
      ) : null}
      {nowTop !== null ? <div className="cal-timeline-now" style={{ top: `${nowTop}%` }} /> : null}
    </div>
  )
}

function formatMinutes(m: number): string {
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`
}
