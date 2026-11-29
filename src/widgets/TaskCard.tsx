import { useRef, type DragEvent, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react'
import type { NotionTask } from '../vite-env'
import { Pill } from './Pill'
import { formatHours } from './formatHours'

type TaskCardProps = {
  task: NotionTask
  onOpen: (task: NotionTask) => void
  onContextMenu?: (task: NotionTask, e: ReactMouseEvent) => void
  /** Contenu sous le titre / tag (ex. date + source en liste). */
  children?: ReactNode
  /** Mode liste : pas de drag, curseur pointer. */
  isStatic?: boolean
  dragging?: boolean
  onDragStart?: (task: NotionTask, e: DragEvent) => void
  onDragEnd?: () => void
  /** Shows a check circle (in place of the urgency dot) to complete the task. */
  onToggleDone?: (task: NotionTask) => void
  /** Effective done state (optimistic override included). */
  done?: boolean
}

export function TaskCard({
  task,
  onOpen,
  onContextMenu,
  children,
  isStatic = false,
  dragging = false,
  onDragStart,
  onDragEnd,
  onToggleDone,
  done = task.done,
}: TaskCardProps) {
  const suppressClick = useRef(false)
  const canDrag = !isStatic && Boolean(onDragStart && onDragEnd)

  return (
    <button
      className={`cal-card no-drag${isStatic ? ' is-static' : ''}${dragging ? ' is-dragging' : ''}${done ? ' is-done' : ''}`}
      type="button"
      draggable={canDrag}
      onDragStart={
        canDrag
          ? (e) => {
              suppressClick.current = true
              onDragStart!(task, e)
            }
          : undefined
      }
      onDragEnd={
        canDrag
          ? () => {
              onDragEnd!()
              // Le click synthétique suit dragEnd : on ne réarme qu'après.
              window.setTimeout(() => {
                suppressClick.current = false
              }, 0)
            }
          : undefined
      }
      onClick={() => {
        if (suppressClick.current) return
        onOpen(task)
      }}
      onContextMenu={
        onContextMenu
          ? (e) => {
              e.preventDefault()
              e.stopPropagation()
              onContextMenu(task, e)
            }
          : undefined
      }
      title={task.sourceLabel ? `${task.title} · ${task.sourceLabel}` : task.title}
      style={task.importanceBg ? { background: task.importanceBg } : undefined}
    >
      <span className="cal-card-title">
        {onToggleDone ? (
          <span
            className={`cal-check${done ? ' is-checked' : ''}`}
            role="checkbox"
            aria-checked={done}
            aria-label={done ? 'Marquer non terminée' : 'Marquer terminée'}
            title={done ? 'Marquer non terminée' : 'Marquer terminée'}
            style={task.urgencyColor ? { ['--check-color' as string]: task.urgencyColor } : undefined}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation()
              onToggleDone(task)
            }}
          />
        ) : (
          <span
            className="cal-dot"
            style={task.urgencyColor ? { background: task.urgencyColor } : undefined}
          />
        )}
        {task.title}
      </span>
      {task.tag ? <Pill label={task.tag} color={task.tagColor ?? '#c4a484'} size="sm" /> : null}
      {task.hoursWorked != null && task.hoursWorked > 0 ? (
        <span className="cal-card-hours">{formatHours(task.hoursWorked)}</span>
      ) : null}
      {children}
    </button>
  )
}
