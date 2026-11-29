import { screen, type Rectangle } from 'electron'
import { fitRectInArea } from './fitBounds'

function intersects(a: Rectangle, b: Rectangle): boolean {
  return (
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y
  )
}

/**
 * Keeps a widget window fully on one screen and never larger than it:
 * fitted into the work area of the display it mostly sits on, or brought
 * back to the primary display (40 px margin) when it is on no display.
 */
export function ensureVisibleBounds(bounds: Rectangle): Rectangle {
  const displays = screen.getAllDisplays()
  if (!displays.length) return bounds

  const visible = displays.some((d) => intersects(bounds, d.workArea))
  if (visible) {
    return fitRectInArea(bounds, screen.getDisplayMatching(bounds).workArea)
  }

  const area = screen.getPrimaryDisplay().workArea
  return fitRectInArea(
    {
      x: area.x + 40,
      y: area.y + 40,
      width: Math.min(bounds.width, area.width - 80),
      height: Math.min(bounds.height, area.height - 80),
    },
    area,
  )
}
