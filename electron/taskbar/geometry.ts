/**
 * Where the taskbar strip and its flyout go, from a display's bounds vs work
 * area (the gap between them is the Windows taskbar). Pure — testable.
 */

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export type TaskbarEdge = 'bottom' | 'top' | 'left' | 'right'

export interface TaskbarLayout {
  edge: TaskbarEdge
  /** True when the work area leaves no gap (auto-hide taskbar) — strip floats at the bottom. */
  autoHidden: boolean
  taskbar: Rect
  strip: Rect
  flyout: Rect
}

/** Windows 11 default taskbar height (DIP) when it is auto-hidden. */
const FALLBACK_TASKBAR_HEIGHT = 48
/** Room for three items; unused width is click-through. */
const STRIP_WIDTH = 560
/** Inset from the left screen edge, like the built-in Widgets button. */
const STRIP_INSET_X = 6
const FLYOUT_WIDTH = 372
const FLYOUT_HEIGHT = 500
const FLYOUT_GAP = 10

export function findTaskbar(bounds: Rect, workArea: Rect): { edge: TaskbarEdge; rect: Rect } | null {
  const bottomGap = bounds.y + bounds.height - (workArea.y + workArea.height)
  const topGap = workArea.y - bounds.y
  const leftGap = workArea.x - bounds.x
  const rightGap = bounds.x + bounds.width - (workArea.x + workArea.width)
  const max = Math.max(bottomGap, topGap, leftGap, rightGap)
  if (max <= 0) return null

  if (bottomGap === max) {
    return {
      edge: 'bottom',
      rect: { x: bounds.x, y: workArea.y + workArea.height, width: bounds.width, height: bottomGap },
    }
  }
  if (topGap === max) {
    return { edge: 'top', rect: { x: bounds.x, y: bounds.y, width: bounds.width, height: topGap } }
  }
  if (leftGap === max) {
    return { edge: 'left', rect: { x: bounds.x, y: bounds.y, width: leftGap, height: bounds.height } }
  }
  return {
    edge: 'right',
    rect: {
      x: workArea.x + workArea.width,
      y: bounds.y,
      width: rightGap,
      height: bounds.height,
    },
  }
}

export function computeTaskbarLayout(bounds: Rect, workArea: Rect): TaskbarLayout {
  const found = findTaskbar(bounds, workArea)
  const autoHidden = !found
  const edge: TaskbarEdge = found?.edge ?? 'bottom'
  const taskbar: Rect = found?.rect ?? {
    x: bounds.x,
    y: bounds.y + bounds.height - FALLBACK_TASKBAR_HEIGHT,
    width: bounds.width,
    height: FALLBACK_TASKBAR_HEIGHT,
  }

  let strip: Rect
  let flyout: Rect
  const flyoutHeight = Math.min(FLYOUT_HEIGHT, Math.max(240, workArea.height - FLYOUT_GAP * 2))

  if (edge === 'bottom' || edge === 'top') {
    strip = {
      x: taskbar.x + STRIP_INSET_X,
      y: taskbar.y,
      width: Math.min(STRIP_WIDTH, taskbar.width),
      height: taskbar.height,
    }
    flyout = {
      x: taskbar.x + FLYOUT_GAP,
      y:
        edge === 'bottom'
          ? taskbar.y - flyoutHeight - FLYOUT_GAP
          : taskbar.y + taskbar.height + FLYOUT_GAP,
      width: FLYOUT_WIDTH,
      height: flyoutHeight,
    }
  } else {
    // Vertical taskbar (Windows 10): a two-line card at the top of it.
    strip = { x: taskbar.x, y: taskbar.y + STRIP_INSET_X, width: taskbar.width, height: 64 }
    flyout = {
      x: edge === 'left' ? taskbar.x + taskbar.width + FLYOUT_GAP : taskbar.x - FLYOUT_WIDTH - FLYOUT_GAP,
      y: taskbar.y + FLYOUT_GAP,
      width: FLYOUT_WIDTH,
      height: flyoutHeight,
    }
  }

  return { edge, autoHidden, taskbar, strip: roundRect(strip), flyout: roundRect(flyout) }
}

function roundRect(r: Rect): Rect {
  return {
    x: Math.round(r.x),
    y: Math.round(r.y),
    width: Math.round(r.width),
    height: Math.round(r.height),
  }
}
