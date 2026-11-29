/**
 * Downloads and parses an iCal timetable feed (ADE or any .ics URL).
 * Uses Electron's network stack (system proxy + Windows certificate store).
 */
import { net } from 'electron'
import { buildCourseEvents } from '../../shared/courses'
import { looksLikeIcal, parseIcal } from '../../shared/ical'
import type { CourseEvent } from '../../shared/types'

const FETCH_TIMEOUT_MS = 30_000
/** ADE exports are ~150 KB; refuse anything absurdly large. */
const MAX_CHARS = 8 * 1024 * 1024

export async function fetchCourseEvents(url: string): Promise<CourseEvent[]> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)
  try {
    const res = await net.fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'text/calendar, text/plain;q=0.8, */*;q=0.5' },
    })
    if (!res.ok) {
      throw new Error(`Le serveur a répondu ${res.status}.`)
    }
    const text = await res.text()
    if (text.length > MAX_CHARS) {
      throw new Error('Fichier calendrier trop volumineux.')
    }
    if (!looksLikeIcal(text)) {
      throw new Error('Ce lien ne renvoie pas un calendrier iCal (.ics).')
    }
    return buildCourseEvents(parseIcal(text))
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('Délai dépassé en téléchargeant l’emploi du temps.')
    }
    throw err
  } finally {
    clearTimeout(timer)
  }
}
