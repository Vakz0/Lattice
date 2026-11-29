/**
 * Taskbar strip: a small transparent, non-activating window docked on the
 * left of the Windows taskbar (where the built-in Widgets/weather button
 * sits), plus a flyout panel opened by clicking it.
 *
 * Why a window and not the Windows Widgets board: the board only hosts
 * MSIX-packaged widget providers; Lattice ships as an NSIS app. So we draw
 * over the taskbar ourselves and keep that honest:
 *  - z-order is re-asserted on a short tick, because clicking the taskbar
 *    raises it above every other topmost window;
 *  - the strip hides while a fullscreen app is in front, like the taskbar;
 *  - geometry follows display / taskbar changes.
 */
import { BrowserWindow, screen } from 'electron'
import {
  appIconPath,
  defaultWebPreferences,
  loadRendererWidget,
} from '../windows/helpers'
import { computeTaskbarLayout, type TaskbarLayout } from './geometry'
import { isFullscreenAppActive } from './foreground'

export const TASKBAR_WIDGET_ID = 'taskbar'
export const TASKBAR_FLYOUT_ID = 'taskbar-flyout'

/** Re-raise + fullscreen check cadence. Each tick is one SetWindowPos at most. */
const KEEP_ON_TOP_MS = 700
/** Ignore the blur that the strip click itself causes right after showing. */
const FLYOUT_BLUR_GRACE_MS = 250

export interface TaskbarControllerDeps {
  windows: Partial<Record<string, BrowserWindow>>
  applyPowerMode: (force?: boolean) => void
}

export function createTaskbarController(deps: TaskbarControllerDeps) {
  let strip: BrowserWindow | null = null
  let flyout: BrowserWindow | null = null
  let keepOnTopTimer: NodeJS.Timeout | null = null
  let hiddenForFullscreen = false
  let flyoutShownAt = 0
  let flyoutHiddenAt = 0
  let displayListenersReady = false

  function layout(): TaskbarLayout {
    const display = screen.getPrimaryDisplay()
    return computeTaskbarLayout(display.bounds, display.workArea)
  }

  function keepOnTop(): void {
    if (!strip || strip.isDestroyed()) return
    const fullscreen = isFullscreenAppActive()
    if (fullscreen && !hiddenForFullscreen) {
      hiddenForFullscreen = true
      strip.hide()
      return
    }
    if (!fullscreen && hiddenForFullscreen) {
      hiddenForFullscreen = false
      strip.showInactive()
    }
    if (!hiddenForFullscreen && strip.isVisible()) {
      strip.setAlwaysOnTop(true, 'screen-saver')
      strip.moveTop()
    }
  }

  function startKeepOnTop(): void {
    if (keepOnTopTimer) return
    keepOnTopTimer = setInterval(keepOnTop, KEEP_ON_TOP_MS)
  }

  function stopKeepOnTop(): void {
    if (keepOnTopTimer) clearInterval(keepOnTopTimer)
    keepOnTopTimer = null
  }

  function reposition(): void {
    const next = layout()
    if (strip && !strip.isDestroyed()) strip.setBounds(next.strip)
    if (flyout && !flyout.isDestroyed()) flyout.setBounds(next.flyout)
  }

  function setupDisplayListeners(): void {
    if (displayListenersReady) return
    displayListenersReady = true
    let timer: NodeJS.Timeout | null = null
    const schedule = () => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => {
        timer = null
        reposition()
      }, 300)
    }
    screen.on('display-metrics-changed', schedule)
    screen.on('display-added', schedule)
    screen.on('display-removed', schedule)
  }

  function createStrip(): BrowserWindow {
    if (strip && !strip.isDestroyed()) return strip
    const { strip: bounds } = layout()

    const win = new BrowserWindow({
      ...bounds,
      show: false,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      // No resize border: otherwise Windows enforces a minimum track size
      // taller than the taskbar.
      thickFrame: false,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      hasShadow: false,
      // WS_EX_NOACTIVATE: clicks work without stealing focus from the user's app.
      focusable: false,
      icon: appIconPath(),
      paintWhenInitiallyHidden: false,
      webPreferences: defaultWebPreferences(),
    })
    win.setAlwaysOnTop(true, 'screen-saver')
    win.setVisibleOnAllWorkspaces(true)

    // Windows keeps frameless windows at least ~64 px tall; the extra part
    // hangs off the bottom of the screen and the renderer sizes itself to the
    // real taskbar height.
    loadRendererWidget(win, TASKBAR_WIDGET_ID, { bar: String(bounds.height) })
    win.webContents.once('did-finish-load', () => {
      if (win.isDestroyed()) return
      win.setBounds(layout().strip)
      win.showInactive()
      deps.applyPowerMode()
    })
    win.on('closed', () => {
      if (strip === win) strip = null
      if (deps.windows[TASKBAR_WIDGET_ID] === win) delete deps.windows[TASKBAR_WIDGET_ID]
      stopKeepOnTop()
      destroyFlyout()
    })

    strip = win
    deps.windows[TASKBAR_WIDGET_ID] = win
    hiddenForFullscreen = false
    setupDisplayListeners()
    startKeepOnTop()
    return win
  }

  function createFlyout(): BrowserWindow {
    if (flyout && !flyout.isDestroyed()) return flyout
    const { flyout: bounds } = layout()

    const win = new BrowserWindow({
      ...bounds,
      show: false,
      frame: false,
      transparent: false,
      backgroundColor: '#191919',
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      hasShadow: true,
      icon: appIconPath(),
      webPreferences: defaultWebPreferences(),
    })
    win.setAlwaysOnTop(true, 'screen-saver')
    loadRendererWidget(win, TASKBAR_FLYOUT_ID)

    win.on('blur', () => {
      if (Date.now() - flyoutShownAt < FLYOUT_BLUR_GRACE_MS) return
      hideFlyout()
    })
    win.on('closed', () => {
      if (flyout === win) flyout = null
    })
    flyout = win
    return win
  }

  function showFlyout(): void {
    const win = createFlyout()
    win.setBounds(layout().flyout)
    flyoutShownAt = Date.now()
    const reveal = () => {
      if (win.isDestroyed()) return
      win.show()
      win.focus()
      win.webContents.send('taskbar-flyout-shown')
    }
    if (win.webContents.isLoading()) win.webContents.once('did-finish-load', reveal)
    else reveal()
  }

  function hideFlyout(): void {
    if (flyout && !flyout.isDestroyed() && flyout.isVisible()) {
      flyout.hide()
      flyoutHiddenAt = Date.now()
    }
  }

  function toggleFlyout(): void {
    if (flyout && !flyout.isDestroyed() && flyout.isVisible()) {
      hideFlyout()
      return
    }
    // A click on the strip while the flyout was open blurs (and hides) it first;
    // don't reopen it from that same click.
    if (Date.now() - flyoutHiddenAt < FLYOUT_BLUR_GRACE_MS) return
    showFlyout()
  }

  function destroyFlyout(): void {
    if (flyout && !flyout.isDestroyed()) flyout.destroy()
    flyout = null
  }

  function destroy(): void {
    stopKeepOnTop()
    destroyFlyout()
    if (strip && !strip.isDestroyed()) strip.destroy()
    strip = null
  }

  return {
    createStrip,
    toggleFlyout,
    hideFlyout,
    destroy,
  }
}

export type TaskbarController = ReturnType<typeof createTaskbarController>
