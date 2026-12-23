import { useEffect, useMemo, useState } from 'react'
import { groupCoursesByDay } from '../../../shared/courses'
import type { CourseEvent, CoursesState } from '../../vite-env'

const EMPTY: CoursesState = { configured: false, events: [], fetchedAt: null, error: null, sync: null }

/** Timetable pushed by the main process (`courses` service). */
export function useCourses() {
  const [state, setState] = useState<CoursesState>(EMPTY)

  useEffect(() => {
    let alive = true
    void window.lattice
      .getCourses()
      .then((next) => {
        if (alive) setState(next)
      })
      .catch(() => undefined)
    const off = window.lattice.onCoursesUpdated(setState)
    return () => {
      alive = false
      off()
    }
  }, [])

  const byDay = useMemo(() => groupCoursesByDay(state.events), [state.events])

  return { ...state, byDay, setState }
}

export type CoursesByDay = Map<string, CourseEvent[]>
