import type { DragEvent, MouseEvent as ReactMouseEvent } from 'react'
import { toIsoDate } from '../../hooks'
import type { CourseEvent, NotionTask } from '../../vite-env'
import { CourseChip } from '../courses/CourseChip'
import { TaskCard } from '../TaskCard'
import { dayLabel } from './dateLabels'
import { DayComposer } from './DayComposer'
import { DayTimeline } from './DayTimeline'

/** Nombre de cartes fantômes par jour, pour une grille de chargement à l’allure naturelle. */
const SKELETON_COUNTS = [1, 2, 0, 1, 2, 1, 0]

export function DayCell({
  day,
  tasks,
  courses = [],
  compactCourses = false,
  nowIso,
  timeline,
  todayIso,
  onOpen,
  onTaskContextMenu,
  onToggleDone,
  isTaskDone,
  loading,
  dropTarget,
  draggingId,
  composing,
  creating,
  onOpenCompose,
  onCancelCompose,
  onCreate,
  onDragOverDay,
  onDragLeaveDay,
  onDropDay,
  onDragStart,
  onDragEnd,
}: {
  day: Date
  tasks: NotionTask[]
  /** Timetable sessions of that day (already sorted). */
  courses?: CourseEvent[]
  /** Month view: one-line chips. */
  compactCourses?: boolean
  nowIso?: string
  /** Week view: courses on an hour timeline, tasks underneath. */
  timeline?: {
    startHour: number
    endHour: number
    tasksById: Map<string, NotionTask>
    onEditCourse: (event: CourseEvent) => void
    onCreateRange: (day: Date, startMin: number, endMin: number) => void
  }
  todayIso: string
  onOpen: (task: NotionTask) => void
  onTaskContextMenu: (task: NotionTask, e: ReactMouseEvent) => void
  onToggleDone: (task: NotionTask) => void
  isTaskDone: (task: NotionTask) => boolean
  loading?: boolean
  dropTarget: boolean
  draggingId: string | null
  composing: boolean
  creating: boolean
  onOpenCompose: () => void
  onCancelCompose: () => void
  onCreate: (title: string) => void
  onDragOverDay: (e: DragEvent, dayIso: string) => void
  onDragLeaveDay: (e: DragEvent, dayIso: string) => void
  onDropDay: (e: DragEvent, dayIso: string) => void
  onDragStart: (task: NotionTask, e: DragEvent) => void
  onDragEnd: () => void
}) {
  const iso = toIsoDate(day)
  const isToday = iso === todayIso
  const skeletonCount = SKELETON_COUNTS[day.getDay()]

  return (
    <div
      className={`cal-cell${iso < todayIso ? ' is-past' : ''}${dropTarget ? ' is-drop-target' : ''}`}
      onDragOver={(e) => onDragOverDay(e, iso)}
      onDragLeave={(e) => onDragLeaveDay(e, iso)}
      onDrop={(e) => onDropDay(e, iso)}
    >
      <div className="cal-cell-head">
        <button
          className="cal-add-btn no-drag"
          type="button"
          onClick={onOpenCompose}
          aria-label={`Ajouter une tâche le ${iso}`}
          title="Ajouter une tâche"
        >
          +
        </button>
        <span className={`cal-day-num${isToday ? ' is-today' : ''}`}>
          {isToday ? day.getDate() : dayLabel(day)}
        </span>
      </div>
      {timeline ? (
        <DayTimeline
          courses={courses}
          startHour={timeline.startHour}
          endHour={timeline.endHour}
          nowIso={nowIso ?? new Date().toISOString()}
          isToday={isToday}
          tasksById={timeline.tasksById}
          onEditCourse={timeline.onEditCourse}
          onCreateRange={(from, to) => timeline.onCreateRange(day, from, to)}
          onOpenTask={onOpen}
        />
      ) : null}
      <div className={`cal-cell-cards${timeline ? ' is-band' : ''}`}>
        {!timeline && courses.length ? (
          <div className="cal-cell-courses">
            {courses.map((event) => (
              <CourseChip key={event.id} event={event} compact={compactCourses} now={nowIso} />
            ))}
          </div>
        ) : null}
        {loading
          ? Array.from({ length: skeletonCount }, (_, i) => (
              <span className="skeleton cal-card-skeleton" key={`skeleton-${i}`} aria-hidden />
            ))
          : tasks.map((task) => (
              <TaskCard
                key={task.id}
                task={task}
                onOpen={onOpen}
                onContextMenu={onTaskContextMenu}
                onToggleDone={onToggleDone}
                done={isTaskDone(task)}
                dragging={draggingId === task.id}
                onDragStart={onDragStart}
                onDragEnd={onDragEnd}
              />
            ))}
        {composing ? (
          <DayComposer busy={creating} onSubmit={onCreate} onCancel={onCancelCompose} />
        ) : null}
      </div>
    </div>
  )
}
