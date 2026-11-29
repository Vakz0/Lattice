/**
 * Minimal iCalendar (RFC 5545) reader: VEVENT blocks only, no recurrence.
 * Enough for exported timetables (ADE, most university feeds). Pure — no I/O.
 */

export interface IcalEvent {
  uid: string | null
  /** ISO 8601. UTC values keep the `Z`; floating/TZID values are read as local time. */
  start: string | null
  end: string | null
  /** True when DTSTART is a date (all-day event). */
  allDay: boolean
  summary: string
  location: string
  description: string
}

/** Joins folded lines (CRLF/LF followed by a space or tab). */
export function unfoldIcal(text: string): string[] {
  return text.replace(/\r\n/g, '\n').replace(/\n[ \t]/g, '').split('\n')
}

/** Reverses TEXT escaping: `\n`, `\,`, `\;`, `\\`. */
export function unescapeIcalText(value: string): string {
  return value.replace(/\\([nN,;\\])/g, (_m, ch: string) =>
    ch === 'n' || ch === 'N' ? '\n' : ch,
  )
}

/**
 * Parses `20261020T140000Z`, `20261020T140000` (local) or `20261020` (date).
 * Returns an ISO string, or null when malformed.
 */
export function parseIcalDate(value: string): { iso: string; allDay: boolean } | null {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/.exec(value.trim())
  if (!m) return null
  const [, y, mo, d, h, mi, s, z] = m
  if (h === undefined) {
    return { iso: `${y}-${mo}-${d}`, allDay: true }
  }
  if (z) {
    return { iso: `${y}-${mo}-${d}T${h}:${mi}:${s}Z`, allDay: false }
  }
  const local = new Date(+y, +mo - 1, +d, +h, +mi, +s)
  return { iso: local.toISOString(), allDay: false }
}

function splitContentLine(line: string): { name: string; value: string } | null {
  const colon = line.indexOf(':')
  if (colon <= 0) return null
  const head = line.slice(0, colon)
  const name = head.split(';')[0].toUpperCase()
  return { name, value: line.slice(colon + 1) }
}

export function parseIcal(text: string): IcalEvent[] {
  const events: IcalEvent[] = []
  let current: IcalEvent | null = null

  for (const line of unfoldIcal(text)) {
    if (line === 'BEGIN:VEVENT') {
      current = {
        uid: null,
        start: null,
        end: null,
        allDay: false,
        summary: '',
        location: '',
        description: '',
      }
      continue
    }
    if (line === 'END:VEVENT') {
      if (current) events.push(current)
      current = null
      continue
    }
    if (!current) continue
    const prop = splitContentLine(line)
    if (!prop) continue

    switch (prop.name) {
      case 'UID':
        current.uid = prop.value.trim() || null
        break
      case 'DTSTART': {
        const parsed = parseIcalDate(prop.value)
        if (parsed) {
          current.start = parsed.iso
          current.allDay = parsed.allDay
        }
        break
      }
      case 'DTEND': {
        const parsed = parseIcalDate(prop.value)
        if (parsed) current.end = parsed.iso
        break
      }
      case 'SUMMARY':
        current.summary = unescapeIcalText(prop.value).trim()
        break
      case 'LOCATION':
        current.location = unescapeIcalText(prop.value).trim()
        break
      case 'DESCRIPTION':
        current.description = unescapeIcalText(prop.value)
        break
      default:
        break
    }
  }

  return events
}

/** Cheap guard before parsing a downloaded body. */
export function looksLikeIcal(text: string): boolean {
  return /^﻿?BEGIN:VCALENDAR/.test(text.trimStart())
}
