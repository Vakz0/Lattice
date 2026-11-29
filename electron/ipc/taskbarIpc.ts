import { ipcMain } from 'electron'
import type { IpcDeps } from './types'

export function registerTaskbarIpc(deps: IpcDeps): void {
  ipcMain.handle('toggle-taskbar-flyout', () => deps.toggleTaskbarFlyout())
  ipcMain.handle('hide-taskbar-flyout', () => deps.hideTaskbarFlyout())
  ipcMain.handle('open-calendar-from-taskbar', () => deps.openCalendar())
}
