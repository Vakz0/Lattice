import { describe, expect, it } from 'vitest'
import { computeTaskbarLayout, findTaskbar } from './geometry'

const SCREEN = { x: 0, y: 0, width: 1920, height: 1080 }

describe('taskbar geometry', () => {
  it('docks the strip on a bottom taskbar, flyout above it', () => {
    const layout = computeTaskbarLayout(SCREEN, { x: 0, y: 0, width: 1920, height: 1032 })
    expect(layout.edge).toBe('bottom')
    expect(layout.autoHidden).toBe(false)
    expect(layout.taskbar).toEqual({ x: 0, y: 1032, width: 1920, height: 48 })
    expect(layout.strip).toMatchObject({ y: 1032, height: 48 })
    expect(layout.strip.x).toBeLessThan(20)
    expect(layout.flyout.y + layout.flyout.height).toBeLessThan(1032)
  })

  it('handles a top taskbar and secondary-monitor offsets', () => {
    const bounds = { x: 1920, y: -200, width: 2560, height: 1440 }
    const layout = computeTaskbarLayout(bounds, { x: 1920, y: -152, width: 2560, height: 1392 })
    expect(layout.edge).toBe('top')
    expect(layout.strip).toMatchObject({ x: 1926, y: -200, height: 48 })
    expect(layout.flyout.y).toBeGreaterThan(-152)
  })

  it('falls back to the bottom edge when the taskbar auto-hides', () => {
    const layout = computeTaskbarLayout(SCREEN, SCREEN)
    expect(layout.autoHidden).toBe(true)
    expect(layout.strip.y).toBe(1032)
  })

  it('detects vertical taskbars', () => {
    expect(findTaskbar(SCREEN, { x: 62, y: 0, width: 1858, height: 1080 })?.edge).toBe('left')
    expect(findTaskbar(SCREEN, { x: 0, y: 0, width: 1858, height: 1080 })?.edge).toBe('right')
  })
})
