import { describe, expect, it } from 'vitest'
import { fitRectInArea } from './fitBounds'

const WORK = { x: 1920, y: 5, width: 1536, height: 816 }

describe('fitRectInArea', () => {
  it('keeps a window that already fits', () => {
    const r = { x: 2076, y: 45, width: 1188, height: 703 }
    expect(fitRectInArea(r, WORK)).toEqual(r)
  })

  it('shrinks a window taller or wider than the screen', () => {
    expect(fitRectInArea({ x: 1950, y: 20, width: 2000, height: 1200 }, WORK)).toEqual({
      x: 1920,
      y: 5,
      width: 1536,
      height: 816,
    })
  })

  it('slides a window hanging off the bottom back in', () => {
    expect(fitRectInArea({ x: 2000, y: 600, width: 900, height: 420 }, WORK)).toEqual({
      x: 2000,
      y: 401,
      width: 900,
      height: 420,
    })
  })
})
