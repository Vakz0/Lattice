import { courseKindLabel, formatCourseTime, shortCourseTitle } from '../../../shared/courses'
import type { CourseEvent } from '../../vite-env'

/** Tooltip with everything ADE knows about the session. */
export function courseTooltip(event: CourseEvent): string {
  const lines = [
    `${formatCourseTime(event.start)}–${formatCourseTime(event.end)} · ${event.title}`,
  ]
  const kind = courseKindLabel(event.kind)
  if (kind) lines.push(kind)
  if (event.location) lines.push(`Salle : ${event.location}`)
  if (event.teachers.length) lines.push(event.teachers.join(', '))
  if (event.note) lines.push(event.note)
  return lines.join('\n')
}

/**
 * One timetable session, compact. Kind drives the accent colour
 * (`data-kind`, see calendar.css → .course-chip).
 */
export function CourseChip({
  event,
  compact = false,
  now,
}: {
  event: CourseEvent
  /** Month view: time + short name only. */
  compact?: boolean
  now?: string
}) {
  const kind = courseKindLabel(event.kind)
  const live = now ? event.start <= now && now < event.end : false
  const past = now ? event.end <= now : false
  return (
    <div
      className={`course-chip${compact ? ' is-compact' : ''}${event.isSlot ? ' is-slot' : ''}${live ? ' is-live' : ''}${past ? ' is-past' : ''}`}
      data-kind={event.kind ?? 'other'}
      title={courseTooltip(event)}
    >
      <span className="course-chip-time">{formatCourseTime(event.start)}</span>
      <span className="course-chip-title">{shortCourseTitle(event)}</span>
      {!compact && (kind || event.location) ? (
        <span className="course-chip-meta">
          {kind ? <span className="course-chip-kind">{kind}</span> : null}
          {event.location ? <span className="course-chip-room">{event.location}</span> : null}
        </span>
      ) : null}
    </div>
  )
}
