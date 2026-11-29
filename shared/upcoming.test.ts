import { describe, expect, it } from 'vitest'
import { dueBucket, dueLabel, groupByDueBucket, sortUpcoming } from './upcoming'

const TODAY = '2026-11-29'

describe('shared/upcoming', () => {
  it('buckets due dates relative to today', () => {
    expect(dueBucket('2026-11-28', TODAY)).toBe('overdue')
    expect(dueBucket('2026-11-29T10:00:00.000+01:00', TODAY)).toBe('today')
    expect(dueBucket('2026-11-30', TODAY)).toBe('tomorrow')
    expect(dueBucket('2026-12-05', TODAY)).toBe('week')
    expect(dueBucket('2026-12-06', TODAY)).toBe('later')
    expect(dueBucket(null, TODAY)).toBe('none')
    expect(dueLabel('2026-11-30', TODAY)).toBe('Demain')
    expect(dueLabel('2026-12-12', TODAY)).toMatch(/12 déc/)
  })

  it('orders open tasks: overdue → soonest → undated, skips done', () => {
    const tasks = [
      { id: 'a', date: null, done: false },
      { id: 'b', date: '2026-12-02', done: false },
      { id: 'c', date: '2026-11-20', done: false },
      { id: 'd', date: '2026-11-29', done: true },
      { id: 'e', date: '2026-11-29', done: false },
    ]
    expect(sortUpcoming(tasks).map((t) => t.id)).toEqual(['c', 'e', 'b', 'a'])
    expect(groupByDueBucket(tasks, TODAY).map((g) => g.bucket)).toEqual([
      'overdue',
      'today',
      'week',
      'none',
    ])
  })
})
