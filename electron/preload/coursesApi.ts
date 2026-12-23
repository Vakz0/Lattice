import { ipcRenderer } from 'electron'
import type {
  CourseEventInput,
  CourseMutationResult,
  CoursesState,
  UpdateCourseEventPayload,
  SaveCoursesSettingsPayload,
  SaveCoursesSettingsResult,
  SaveCoursesSyncPayload,
} from '../../shared/types'

export function createCoursesApi() {
  return {
    getCourses: (): Promise<CoursesState> => ipcRenderer.invoke('get-courses'),
    refreshCourses: (): Promise<CoursesState> => ipcRenderer.invoke('refresh-courses'),
    saveCoursesSettings: (
      payload: SaveCoursesSettingsPayload,
    ): Promise<SaveCoursesSettingsResult> =>
      ipcRenderer.invoke('save-courses-settings', payload),
    saveCoursesSync: (payload: SaveCoursesSyncPayload): Promise<SaveCoursesSettingsResult> =>
      ipcRenderer.invoke('save-courses-sync', payload),
    addCourseEvent: (input: CourseEventInput): Promise<CourseMutationResult> =>
      ipcRenderer.invoke('add-course-event', input),
    updateCourseEvent: (payload: UpdateCourseEventPayload): Promise<CourseMutationResult> =>
      ipcRenderer.invoke('update-course-event', payload),
    deleteCourseEvent: (id: string): Promise<CourseMutationResult> =>
      ipcRenderer.invoke('delete-course-event', id),
    resetCourseEvent: (id: string): Promise<CourseMutationResult> =>
      ipcRenderer.invoke('reset-course-event', id),
    onCoursesUpdated: (cb: (state: CoursesState) => void) => {
      const listener = (_: unknown, state: CoursesState) => cb(state)
      ipcRenderer.on('courses-updated', listener)
      return () => ipcRenderer.removeListener('courses-updated', listener)
    },
  }
}
