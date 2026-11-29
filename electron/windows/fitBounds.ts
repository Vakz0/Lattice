/** Pure rectangle helpers for keeping widget windows on screen. */

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

/**
 * Shrinks `rect` to fit inside `area` (a display work area) and slides it
 * back in if it hangs off an edge. Never larger than the screen.
 */
export function fitRectInArea(rect: Rect, area: Rect, minSize = { width: 120, height: 80 }): Rect {
  const width = Math.max(Math.min(minSize.width, area.width), Math.min(rect.width, area.width))
  const height = Math.max(Math.min(minSize.height, area.height), Math.min(rect.height, area.height))
  const x = Math.min(Math.max(rect.x, area.x), area.x + area.width - width)
  const y = Math.min(Math.max(rect.y, area.y), area.y + area.height - height)
  return { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) }
}
