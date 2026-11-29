import { describe, expect, it } from 'vitest'
import { looksLikeIcal, parseIcal, parseIcalDate, unescapeIcalText } from './ical'
import {
  applyCourseUserData,
  buildCourseEvents,
  diffCourseEdit,
  makeCustomCourse,
  cleanCourseTitle,
  cleanLocation,
  currentOrNextCourse,
  normalizeCalendarUrl,
  parseAdeBracket,
  layoutDayTimeline,
  shortCourseTitle,
  timelineRange,
} from './courses'

/** Shape of an ADE (INSA Lyon) export, with folded lines and CRLF. */
const ADE_SAMPLE = [
  'BEGIN:VCALENDAR',
  'PRODID:-//ADE/version 6.0',
  'BEGIN:VEVENT',
  'DTSTART:20260929T070000Z',
  'DTEND:20260929T080000Z',
  'SUMMARY:FIMI:1:S1::PH-AV1:CM::AV1 #003',
  'LOCATION:106-01-01 - Amphi Vannier',
  'DESCRIPTION:\\n[FIMI-1-S1-EC-PH-AV1:CM] Physique 1\\n()\\n\\nFIMI:1:S1::PH-AV',
  ' 1:CM::AV1\\nDALMAS Florent\\n\\n(Exporté le:29/11/2026 14:27)\\n\\n',
  'UID:ADE-1',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'DTSTART:20261020T140000Z',
  'DTEND:20261020T160000Z',
  'SUMMARY:FIMI:1:S0::LV:EDT::033 #005',
  'LOCATION:',
  'DESCRIPTION:\\n[FIMI-1-S0~LV:EDT] Créneau LV\\n()\\n\\nFIMI:1:S0::LV:EDT::033\\n\\n',
  'UID:ADE-2',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'DTSTART:20261020T140000Z',
  'DTEND:20261020T160000Z',
  'SUMMARY:HU:L:S1::ANG-1:TD::ANG-1AVE-M16--03 #004',
  'LOCATION:0304-01-08',
  'DESCRIPTION:\\n[HU-L-S1-CMP-ANG-1--AVE:TD] Composition ANG-1--AVE\\n()\\n\\nH',
  ' U:L:S1::ANG-1:TD::ANG-1AVE-M16--03\\nMCKEE Alex\\n\\n(Exporté le:29/11/2026',
  '  14:27)\\n\\n',
  'UID:ADE-3',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'DTSTART:20261110T130000Z',
  'DTEND:20261110T150000Z',
  'SUMMARY:FIMI:1:S0::EPS:EDT::033 #007',
  'DESCRIPTION:\\n[FIMI-1-S0~EPS:EDT] Créneau EPS\\n()\\n\\nFIMI:1:S0::EPS:EDT::033\\n\\n',
  'UID:ADE-4',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'DTSTART:20261105T080000Z',
  'DTEND:20261105T100000Z',
  'SUMMARY:FIMI:1:S1::OMNI-AV1:EV::AV1 IE',
  "DESCRIPTION:\\n[FIMI-1-S1-EC-OMNI-AV1:EV] Outils mathématiques et numériques pour l'ingénieur(e) 1 /Mathematical and Numerical Tools for Engineering 1\\n(amphi GODET)\\n\\nFIMI:1:S1::OMNI-AV1:EV::AV1\\nROGGERO Aurelien\\nMARCHALOT Julien\\n\\n",
  'UID:ADE-5',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'DTSTART:20261001T120000Z',
  'DTEND:20261001T130000Z',
  'SUMMARY:FIMI:1:S0::ACT:EDT::033 Elections délégués',
  'DESCRIPTION:\\n[FIMI-1-S0~ACT:EDT] Créneau ACT - Elections délégués\\n()\\n\\nFIMI:1:S0::ACT:EDT::033\\n\\n',
  'UID:ADE-6',
  'END:VEVENT',
  'END:VCALENDAR',
].join('\r\n')

describe('shared/ical', () => {
  it('parses dates, escapes and folded lines', () => {
    expect(parseIcalDate('20261020T140000Z')).toEqual({ iso: '2026-10-20T14:00:00Z', allDay: false })
    expect(parseIcalDate('20261020')).toEqual({ iso: '2026-10-20', allDay: true })
    expect(parseIcalDate('nope')).toBeNull()
    expect(unescapeIcalText('a\\nb\\, c\\; d\\\\')).toBe('a\nb, c; d\\')
    expect(looksLikeIcal(ADE_SAMPLE)).toBe(true)
    expect(looksLikeIcal('<html>')).toBe(false)

    const events = parseIcal(ADE_SAMPLE)
    expect(events).toHaveLength(6)
    expect(events[0].description).toContain('FIMI:1:S1::PH-AV1:CM::AV1\nDALMAS Florent')
  })
})

describe('shared/courses', () => {
  it('reads ADE code, kind, title, room and teachers', () => {
    const courses = buildCourseEvents(parseIcal(ADE_SAMPLE))
    const physics = courses.find((c) => c.id === 'ADE-1')!
    expect(physics).toMatchObject({
      title: 'Physique 1',
      code: 'PH-AV1',
      kind: 'CM',
      location: 'Amphi Vannier',
      teachers: ['DALMAS Florent'],
      note: null,
      isSlot: false,
    })

    const omni = courses.find((c) => c.id === 'ADE-5')!
    expect(omni.title).toBe("Outils mathématiques et numériques pour l'ingénieur(e) 1")
    expect(omni.note).toBe('amphi GODET')
    expect(omni.teachers).toEqual(['ROGGERO Aurelien', 'MARCHALOT Julien'])

    const english = courses.find((c) => c.id === 'ADE-3')!
    expect(english.teachers).toEqual(['MCKEE Alex'])
    expect(english.location).toBe('0304-01-08')
  })

  it('drops slots hidden by a real course, keeps named créneaux', () => {
    const courses = buildCourseEvents(parseIcal(ADE_SAMPLE))
    const ids = courses.map((c) => c.id)
    expect(ids).not.toContain('ADE-2') // Créneau LV behind the English TD
    expect(ids).toContain('ADE-4') // free Créneau EPS stays, flagged
    expect(courses.find((c) => c.id === 'ADE-4')?.isSlot).toBe(true)
    expect(courses.find((c) => c.id === 'ADE-6')).toMatchObject({
      title: 'Elections délégués',
      isSlot: false,
    })
    expect(ids[0]).toBe('ADE-1') // sorted by start
  })

  it('falls back to SUMMARY for non-ADE feeds', () => {
    const generic = buildCourseEvents(
      parseIcal(
        'BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:x\nDTSTART:20261201T090000Z\nDTEND:20261201T100000Z\nSUMMARY:Réunion\\, salle B\nLOCATION:B10\nEND:VEVENT\nEND:VCALENDAR',
      ),
    )
    expect(generic[0]).toMatchObject({ title: 'Réunion, salle B', location: 'B10', kind: null })
  })

  it('finds the ongoing or next course', () => {
    const courses = buildCourseEvents(parseIcal(ADE_SAMPLE))
    expect(currentOrNextCourse(courses, new Date('2026-09-29T07:30:00Z'))?.id).toBe('ADE-1')
    expect(currentOrNextCourse(courses, new Date('2026-09-29T09:00:00Z'))?.id).toBe('ADE-6')
    expect(currentOrNextCourse(courses, new Date('2027-01-01T00:00:00Z'))).toBeNull()
  })

  it('cleans helpers', () => {
    expect(parseAdeBracket('FIMI-1-S1-EC-PH-AV1:CM')).toEqual({ code: 'PH-AV1', kind: 'CM' })
    expect(parseAdeBracket('FIMI-1-S0~EPS:EDT')).toEqual({ code: 'EPS', kind: 'EDT' })
    expect(cleanCourseTitle('Cultures. Sciences. Sociétés 1 -')).toBe('Cultures. Sciences. Sociétés 1')
    expect(cleanLocation('107-01-09 - F1.4 CAO')).toBe('F1.4 CAO')
    expect(cleanLocation('')).toBeNull()
    expect(normalizeCalendarUrl('webcal://ade.example/cal')).toBe('https://ade.example/cal')
    expect(normalizeCalendarUrl('file:///c:/x')).toBeNull()
    expect(normalizeCalendarUrl('pas une url')).toBeNull()
    expect(shortCourseTitle({ title: 'Mathématiques S1 AV1', code: 'MA-AV1' })).toBe('Mathématiques')
    expect(
      shortCourseTitle({
        title: "Outils mathématiques et numériques pour l'ingénieur(e) 1",
        code: 'OMNI-AV1',
      }),
    ).toBe('OMNI')
    expect(shortCourseTitle({ title: 'Physique 1', code: null })).toBe('Physique 1')
  })
})

describe('course timeline layout', () => {
  /** Local-time ISO helper so the test does not depend on the machine timezone. */
  const at = (h: number, m = 0) => new Date(2026, 11, 2, h, m).toISOString()

  it('spans whole hours around the courses, with a default window', () => {
    expect(timelineRange([])).toEqual({ startHour: 8, endHour: 18 })
    expect(timelineRange([{ start: at(8), end: at(19, 30) }])).toEqual({ startHour: 8, endHour: 20 })
    expect(timelineRange([{ start: at(7, 45), end: at(9) }])).toEqual({ startHour: 7, endHour: 18 })
  })

  it('places blocks proportionally and keeps the 11h–13h gap', () => {
    const events = [
      { id: 'a', start: at(8), end: at(10) },
      { id: 'b', start: at(14), end: at(16) },
    ]
    const [a, b] = layoutDayTimeline(events, 8, 18)
    expect(a).toMatchObject({ top: 0, height: 20, lane: 0, lanes: 1 })
    expect(b).toMatchObject({ top: 60, height: 20 })
  })

  it('splits overlapping courses into lanes', () => {
    const blocks = layoutDayTimeline(
      [
        { id: 'a', start: at(10), end: at(12) },
        { id: 'b', start: at(11), end: at(12) },
        { id: 'c', start: at(14), end: at(15) },
      ],
      8,
      18,
    )
    expect(blocks.map((b) => [b.lane, b.lanes])).toEqual([
      [0, 2],
      [1, 2],
      [0, 1],
    ])
  })
})

describe('course user edits', () => {
  const feed = buildCourseEvents(parseIcal(ADE_SAMPLE))
  const physics = feed.find((c) => c.id === 'ADE-1')!

  it('stores only changed fields and resets when back to ADE values', () => {
    const edit = diffCourseEdit(physics, {
      start: physics.start,
      end: physics.end,
      title: 'Physique 1',
      kind: 'EV',
      location: 'Amphi Vannier',
      taskId: 'task-1',
    })
    expect(edit).toEqual({ kind: 'EV', taskId: 'task-1' })
    expect(
      diffCourseEdit(physics, { start: physics.start, end: physics.end, title: 'Physique 1', kind: 'CM' }),
    ).toBeNull()
  })

  it('applies edits, hides, and merges custom slots in time order', () => {
    const custom = makeCustomCourse('custom-1', {
      start: '2026-09-29T06:00:00Z',
      end: '2026-09-29T07:00:00Z',
      title: ' Réunion ',
    })
    const merged = applyCourseUserData(feed, {
      edits: { 'ADE-1': { kind: 'EV', taskId: 'task-1' }, 'ADE-3': { hidden: true } },
      custom: [custom],
    })
    expect(merged[0]).toMatchObject({ id: 'custom-1', title: 'Réunion', isCustom: true })
    expect(merged.find((c) => c.id === 'ADE-1')).toMatchObject({
      kind: 'EV',
      taskId: 'task-1',
      title: 'Physique 1',
      edited: true,
    })
    expect(merged.some((c) => c.id === 'ADE-3')).toBe(false)
  })
  it('tracks the done flag on ADE edits and custom slots', () => {
    const base = { start: physics.start, end: physics.end, title: physics.title, kind: physics.kind }
    expect(diffCourseEdit(physics, { ...base, done: true })).toEqual({ done: true })
    expect(diffCourseEdit(physics, { ...base, done: false })).toBeNull()
    const merged = applyCourseUserData(feed, { edits: { 'ADE-1': { done: true } }, custom: [] })
    expect(merged.find((c) => c.id === 'ADE-1')?.done).toBe(true)
    const rev = makeCustomCourse('custom-2', { ...base, title: 'Révision', kind: 'REV', done: true })
    expect(rev).toMatchObject({ kind: 'REV', done: true })
    expect(makeCustomCourse('custom-3', { ...base, title: 'x' }).done).toBeUndefined()
  })
})
