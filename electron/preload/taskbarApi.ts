import { ipcRenderer } from 'electron'

export function createTaskbarApi() {
  return {
    toggleTaskbarFlyout: (): Promise<void> => ipcRenderer.invoke('toggle-taskbar-flyout'),
    hideTaskbarFlyout: (): Promise<void> => ipcRenderer.invoke('hide-taskbar-flyout'),
    openCalendarFromTaskbar: (): Promise<void> =>
      ipcRenderer.invoke('open-calendar-from-taskbar'),
    onTaskbarFlyoutShown: (cb: () => void) => {
      const listener = () => cb()
      ipcRenderer.on('taskbar-flyout-shown', listener)
      return () => ipcRenderer.removeListener('taskbar-flyout-shown', listener)
    },
  }
}
