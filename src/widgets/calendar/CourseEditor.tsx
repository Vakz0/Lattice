import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { CourseEvent, NotionTask } from '../../vite-env'
import { ButtonSpinner } from '../Spinner'

/** What the editor opens on: an existing slot, or a range picked on the timeline. */
export type CourseEditorTarget =
  | { mode: 'edit'; event: CourseEvent }
  | { mode: 'new'; day: Date; startMin: number; endMin: number }

const KIND_OPTIONS: { value: string; label: string }[] = [
  { value: '', label: 'Autre (réunion, perso…)' },
  { value: 'REV', label: 'Révision' },
  { value: 'CM', label: 'CM' },
  { value: 'TD', label: 'TD' },
  { value: 'TP', label: 'TP' },
  { value: 'EV', label: 'Évaluation' },
  { value: 'PR', label: 'Projet' },
]

function hhmm(minutes: number): string {
  const m = Math.max(0, Math.min(24 * 60 - 1, minutes))
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
}

function minutesOf(iso: string): number {
  const d = new Date(iso)
  return d.getHours() * 60 + d.getMinutes()
}

function parseHHMM(value: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(value)
  if (!m) return null
  const h = Number(m[1])
  const min = Number(m[2])
  return h < 24 && min < 60 ? h * 60 + min : null
}

/** Local day + minutes → ISO instant. */
function toIso(day: Date, minutes: number): string {
  const d = new Date(day)
  d.setHours(0, 0, 0, 0)
  d.setMinutes(minutes)
  return d.toISOString()
}

/**
 * Modal to add a slot (from a range dragged on the timeline) or edit one:
 * rename, change type (e.g. a "projet" session that is really an exam),
 * move it, link the Notion task it corresponds to. Edits on ADE slots stay
 * local and survive timetable refreshes.
 */
export function CourseEditor({
  target,
  tasks,
  isTaskDone,
  onToggleTaskDone,
  onClose,
}: {
  target: CourseEditorTarget
  tasks: NotionTask[]
  isTaskDone: (task: NotionTask) => boolean
  onToggleTaskDone: (task: NotionTask) => Promise<{ ok: boolean; message?: string }>
  onClose: () => void
}) {
  const event = target.mode === 'edit' ? target.event : null
  const day = target.mode === 'edit' ? new Date(target.event.start) : target.day

  const [title, setTitle] = useState(event?.title ?? '')
  const [kind, setKind] = useState(event?.kind && event.kind !== 'EDT' ? event.kind : '')
  const [start, setStart] = useState(hhmm(event ? minutesOf(event.start) : target.mode === 'new' ? target.startMin : 0))
  const [end, setEnd] = useState(hhmm(event ? minutesOf(event.end) : target.mode === 'new' ? target.endMin : 60))
  const [location, setLocation] = useState(event?.location ?? '')
  const [taskId, setTaskId] = useState(event?.taskId ?? '')
  const [note, setNote] = useState(event?.note ?? '')
  const [done, setDone] = useState(Boolean(event?.done))
  const [busy, setBusy] = useState<'save' | 'delete' | 'reset' | 'done' | null>(null)
  /** Completing the linked task asks for a confirmation first. */
  const [confirmDone, setConfirmDone] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const titleRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    titleRef.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  // Keep a linked task selectable even if it is done / filtered out.
  const taskOptions = tasks.filter((t) => !t.done || t.id === taskId)

  const dayLabel = day.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })

  // Only the task already saved on the slot (not a pending pick in the select).
  const linkedTask = event?.taskId ? tasks.find((t) => t.id === event.taskId) : undefined
  const linkedDone = linkedTask ? isTaskDone(linkedTask) : false

  async function run(kindOfAction: 'save' | 'delete' | 'reset' | 'done', action: () => Promise<{ ok: boolean; message?: string }>) {
    setBusy(kindOfAction)
    setError(null)
    try {
      const res = await action()
      if (res.ok) onClose()
      else setError(res.message ?? 'Action impossible.')
    } catch (err) {
      setError(String(err))
    } finally {
      setBusy(null)
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    const s = parseHHMM(start)
    const en = parseHHMM(end)
    if (s === null || en === null) {
      setError('Horaires au format HH:MM.')
      return
    }
    if (en <= s) {
      setError('La fin doit être après le début.')
      return
    }
    const input = {
      title,
      start: toIso(day, s),
      end: toIso(day, en),
      kind: kind || null,
      location: location || null,
      note: note || null,
      taskId: taskId || null,
      done,
    }
    void run('save', () =>
      event
        ? window.lattice.updateCourseEvent({ id: event.id, patch: input })
        : window.lattice.addCourseEvent(input),
    )
  }

  return (
    <div className="course-editor-backdrop no-drag" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form className="course-editor" onSubmit={submit}>
        <div className="course-editor-head">
          <h2>{event ? 'Modifier le créneau' : 'Nouveau créneau'}</h2>
          <span className="course-editor-day">{dayLabel}</span>
        </div>

        <label className="course-editor-field">
          <span>Titre</span>
          <input
            ref={titleRef}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Réunion, révision, …"
            disabled={busy !== null}
          />
        </label>

        <div className="course-editor-row">
          <label className="course-editor-field">
            <span>Début</span>
            <input type="time" step={900} value={start} onChange={(e) => setStart(e.target.value)} disabled={busy !== null} />
          </label>
          <label className="course-editor-field">
            <span>Fin</span>
            <input type="time" step={900} value={end} onChange={(e) => setEnd(e.target.value)} disabled={busy !== null} />
          </label>
        </div>

        <div className="course-editor-row">
          <label className="course-editor-field">
            <span>Type</span>
            <select value={kind} onChange={(e) => setKind(e.target.value)} disabled={busy !== null}>
              {KIND_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
          <label className="course-editor-field">
            <span>Salle</span>
            <input value={location} onChange={(e) => setLocation(e.target.value)} disabled={busy !== null} />
          </label>
        </div>

        <label className="course-editor-field">
          <span>Tâche liée</span>
          <select value={taskId} onChange={(e) => setTaskId(e.target.value)} disabled={busy !== null}>
            <option value="">Aucune</option>
            {taskOptions.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title}
              </option>
            ))}
          </select>
        </label>

        <label className="course-editor-field">
          <span>Notes</span>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={2}
            placeholder="Contenu de la séance, consignes…"
            disabled={busy !== null}
          />
        </label>

        <label className="course-editor-check">
          <input type="checkbox" checked={done} onChange={(e) => setDone(e.target.checked)} disabled={busy !== null} />
          <span>Séance faite</span>
        </label>

        {linkedTask ? (
          <div className="course-editor-task-done">
            {confirmDone ? (
              <>
                <p>
                  {linkedDone
                    ? `Rouvrir « ${linkedTask.title} » ?`
                    : `Marquer « ${linkedTask.title} » comme terminée ?`}
                </p>
                <button
                  type="button"
                  className="course-editor-btn"
                  disabled={busy !== null}
                  onClick={() => setConfirmDone(false)}
                >
                  Annuler
                </button>
                <button
                  type="button"
                  className="course-editor-btn is-primary"
                  disabled={busy !== null}
                  onClick={() => void run('done', () => onToggleTaskDone(linkedTask))}
                >
                  {busy === 'done' ? <ButtonSpinner label="…" /> : 'Confirmer'}
                </button>
              </>
            ) : (
              <button
                type="button"
                className="course-editor-btn is-success"
                disabled={busy !== null}
                onClick={() => setConfirmDone(true)}
              >
                {linkedDone ? '↺ Rouvrir la tâche' : '✓ Marquer la tâche terminée'}
              </button>
            )}
          </div>
        ) : null}

        {event && !event.isCustom && event.teachers.length ? (
          <p className="course-editor-hint">{event.teachers.join(', ')}</p>
        ) : null}
        {error ? <p className="course-editor-error">{error}</p> : null}

        <div className="course-editor-actions">
          {event ? (
            <button
              type="button"
              className="course-editor-btn is-danger"
              disabled={busy !== null}
              onClick={() => void run('delete', () => window.lattice.deleteCourseEvent(event.id))}
              title={event.isCustom ? 'Supprimer ce créneau' : 'Masquer ce cours (rétablissable depuis ADE)'}
            >
              {busy === 'delete' ? <ButtonSpinner label="…" /> : event.isCustom ? 'Supprimer' : 'Masquer'}
            </button>
          ) : null}
          {event?.edited ? (
            <button
              type="button"
              className="course-editor-btn"
              disabled={busy !== null}
              onClick={() => void run('reset', () => window.lattice.resetCourseEvent(event.id))}
              title="Revenir aux informations ADE"
            >
              {busy === 'reset' ? <ButtonSpinner label="…" /> : 'Rétablir ADE'}
            </button>
          ) : null}
          <span className="course-editor-spacer" />
          <button type="button" className="course-editor-btn" onClick={onClose} disabled={busy !== null}>
            Annuler
          </button>
          <button type="submit" className="course-editor-btn is-primary" disabled={busy !== null || !title.trim()}>
            {busy === 'save' ? <ButtonSpinner label="…" /> : event ? 'Enregistrer' : 'Ajouter'}
          </button>
        </div>
      </form>
    </div>
  )
}
