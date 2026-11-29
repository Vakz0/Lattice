/**
 * "Is a fullscreen app in front?" for the taskbar strip, using the shell's
 * own answer (SHQueryUserNotificationState — what Windows uses to hold
 * notifications during games, videos and slideshows).
 *
 * Why not compare the foreground window rect with the monitor: frameless
 * apps (Electron, Chromium) report a monitor-sized rect when merely
 * maximized, so the strip would vanish while the taskbar is still visible.
 */
import koffi from 'koffi'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type NativeFn = (...args: any[]) => any

/** QUERY_USER_NOTIFICATION_STATE values meaning "something is fullscreen". */
const QUNS_BUSY = 2
const QUNS_RUNNING_D3D_FULL_SCREEN = 3
const QUNS_PRESENTATION_MODE = 4

let SHQueryUserNotificationState: NativeFn | null = null
let state: 'idle' | 'ready' | 'failed' = 'idle'

function init(): boolean {
  if (state === 'ready') return true
  if (state === 'failed') return false
  try {
    const shell32 = koffi.load('shell32.dll')
    SHQueryUserNotificationState = shell32.func(
      'long __stdcall SHQueryUserNotificationState(_Out_ int *pquns)',
    )
    state = 'ready'
    return true
  } catch (err) {
    console.error('Taskbar strip: shell32 init failed', err)
    state = 'failed'
    return false
  }
}

/** Dev escape hatch: screen-recording / remote-control overlays can look fullscreen. */
const IGNORE_FULLSCREEN = process.env.LATTICE_TASKBAR_IGNORE_FULLSCREEN === '1'

export function isFullscreenAppActive(): boolean {
  if (IGNORE_FULLSCREEN || process.platform !== 'win32' || !init()) return false
  try {
    const out = [0]
    const hr = SHQueryUserNotificationState!(out) as number
    if (hr !== 0) return false
    const quns = out[0]
    return (
      quns === QUNS_BUSY ||
      quns === QUNS_RUNNING_D3D_FULL_SCREEN ||
      quns === QUNS_PRESENTATION_MODE
    )
  } catch (err) {
    console.debug('Taskbar strip: fullscreen probe failed', err)
    return false
  }
}
