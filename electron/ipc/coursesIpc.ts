import { ipcMain } from 'electron'
import { normalizeCalendarUrl } from '../../shared/courses'
import { saveConfig } from '../config'
import type {
  CourseEventInput,
  CourseMutationResult,
  CoursesState,
  UpdateCourseEventPayload,
  SaveCoursesSettingsPayload,
  SaveCoursesSettingsResult,
} from '../../shared/types'
import type { IpcDeps } from './types'

export function registerCoursesIpc(deps: IpcDeps): void {
  const courses = deps.courses

  ipcMain.handle('get-courses', (): CoursesState => courses.getState())
  ipcMain.handle('refresh-courses', (): Promise<CoursesState> => courses.refresh())

  ipcMain.handle('add-course-event', async (_e, input: CourseEventInput): Promise<CourseMutationResult> => {
    const error = validateInput(input)
    if (error) return { ok: false, message: error, state: courses.getState() }
    return { ok: true, state: await courses.addEvent(cleanInput(input)) }
  })
  ipcMain.handle(
    'update-course-event',
    async (_e, payload: UpdateCourseEventPayload): Promise<CourseMutationResult> => {
      const error = typeof payload?.id === 'string' && payload.id ? validateInput(payload.patch) : 'Créneau inconnu.'
      if (error) return { ok: false, message: error, state: courses.getState() }
      return { ok: true, state: await courses.updateEvent(payload.id, cleanInput(payload.patch)) }
    },
  )
  ipcMain.handle('delete-course-event', async (_e, id: string): Promise<CourseMutationResult> => {
    if (typeof id !== 'string' || !id) return { ok: false, message: 'Créneau inconnu.', state: courses.getState() }
    return { ok: true, state: await courses.deleteEvent(id) }
  })
  ipcMain.handle('reset-course-event', async (_e, id: string): Promise<CourseMutationResult> => {
    if (typeof id !== 'string' || !id) return { ok: false, message: 'Créneau inconnu.', state: courses.getState() }
    return { ok: true, state: await courses.resetEvent(id) }
  })
  ipcMain.handle(
    'save-courses-settings',
    async (_e, payload: SaveCoursesSettingsPayload): Promise<SaveCoursesSettingsResult> => {
      const raw = typeof payload?.icalUrl === 'string' ? payload.icalUrl : null
      if (raw === null) {
        return { ok: false, message: 'Payload invalide.', state: courses.getState() }
      }

      const config = deps.getConfig()
      if (!raw.trim()) {
        config.courses = {}
        deps.setConfig(config)
        await saveConfig(config)
        const state = await courses.onUrlChanged()
        return { ok: true, message: 'Emploi du temps retiré.', state }
      }

      const url = normalizeCalendarUrl(raw)
      if (!url) {
        return {
          ok: false,
          message: 'Lien invalide — collez l’URL iCal (https://…) fournie par ADE.',
          state: courses.getState(),
        }
      }

      const previous = config.courses
      config.courses = { ...config.courses, icalUrl: url }
      deps.setConfig(config)
      const state = await courses.onUrlChanged()

      if (state.error || !state.fetchedAt) {
        // Do not keep a link that does not work.
        config.courses = previous
        deps.setConfig(config)
        await courses.onUrlChanged()
        return {
          ok: false,
          message: state.error ?? 'Import impossible.',
          state: courses.getState(),
        }
      }

      await saveConfig(config)
      deps.applyPowerMode(true)
      const n = state.events.length
      return {
        ok: true,
        message: `Emploi du temps importé · ${n} cours.`,
        state,
      }
    },
  )
}

const optionalString = (v: unknown) => (typeof v === 'string' ? v : null)

function validateInput(input: CourseEventInput | undefined): string | null {
  if (!input || typeof input !== 'object') return 'Payload invalide.'
  if (typeof input.title !== 'string' || !input.title.trim()) return 'Donnez un titre au créneau.'
  const start = Date.parse(input.start)
  const end = Date.parse(input.end)
  if (!Number.isFinite(start) || !Number.isFinite(end)) return 'Horaires invalides.'
  if (end <= start) return 'La fin doit être après le début.'
  return null
}

/** Keeps only known fields, normalized to ISO UTC. */
function cleanInput(input: CourseEventInput): CourseEventInput {
  const out: CourseEventInput = {
    start: new Date(input.start).toISOString().replace('.000Z', 'Z'),
    end: new Date(input.end).toISOString().replace('.000Z', 'Z'),
    title: input.title.trim().slice(0, 200),
  }
  if ('kind' in input) out.kind = optionalString(input.kind)
  if ('location' in input) out.location = optionalString(input.location)
  if ('note' in input) out.note = optionalString(input.note)
  if ('taskId' in input) out.taskId = optionalString(input.taskId)
  return out
}
