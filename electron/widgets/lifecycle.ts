/**
 * Enable/disable widgets and keep runtime services in sync.
 *
 * Why this exists: `enabled` in config is not “window visible”. Enabling a
 * desktop widget creates its BrowserWindow; popup widgets stay lazy until a
 * tray click. `recomputeServices` starts/stops Notion fetch, activity tracker,
 * and temp-daemon based on what enabled widgets declare — so orphans like
 * system-stats/temp-daemon only run when an (external) consumer needs them.
 */
import type { BrowserWindow } from 'electron'
import type {
  ActivityDaySummary,
  AppConfig,
  CatalogWidgetInfo,
  NotionTask,
} from '../../shared/types'
import type { WidgetDefinition, WidgetServiceId } from '../../shared/widget'
import {
  isActivityTrackerRunning,
  setActivityUpdatedListener,
  startActivityTracker,
  stopActivityTracker,
} from '../activity'
import { setWidgetEnabled } from '../config'
import { broadcastToAllWindows } from '../notify'
import { isTempServiceRunning, stopTempDaemon } from '../system'
import {
  getAllWidgetDefinitions,
  getAllWidgetDefinitionsCached,
  getWidgetDefinition,
} from './registry'

export interface WidgetLifecycleDeps {
  getConfig: () => AppConfig
  setConfig: (config: AppConfig) => void
  windows: Partial<Record<string, BrowserWindow>>
  isEnabled: (id: string) => boolean
  hasService: (service: WidgetServiceId) => boolean
  createWidgetWindow: (id: string, opts?: { show?: boolean }) => BrowserWindow
  /** Docks the taskbar strip (placement `taskbar`). */
  createTaskbarWindow: () => BrowserWindow
  /** Starts/stops the timetable service. */
  syncCoursesService: () => void
  getTasksCache: () => NotionTask[]
  setTasksCache: (tasks: NotionTask[]) => void
  refreshNotion: (force?: boolean) => Promise<NotionTask[]>
  applyPowerMode: (force?: boolean) => void
  sendTo: (ids: string[], channel: string, payload: unknown) => void
  activityWidgetIds: () => string[]
}

export function createWidgetLifecycle(deps: WidgetLifecycleDeps) {
  function openWindowFor(def: WidgetDefinition): void {
    if (def.placement === 'desktop') deps.createWidgetWindow(def.id)
    else if (def.placement === 'taskbar') deps.createTaskbarWindow()
  }

  function listCatalogWidgets(): CatalogWidgetInfo[] {
    return getAllWidgetDefinitionsCached().map((d) => ({
      id: d.id,
      label: d.label,
      description: d.description,
      source: d.source,
      placement: d.placement,
      enabled: deps.isEnabled(d.id),
    }))
  }

  function broadcastWidgetsChanged(): void {
    broadcastToAllWindows('widgets-changed', listCatalogWidgets())
  }

  function pushActivitySummary(summary: ActivityDaySummary): void {
    deps.sendTo(deps.activityWidgetIds(), 'activity-updated', summary)
  }

  function syncActivityService(): void {
    const needed = deps.hasService('activity-tracker')
    if (needed && !isActivityTrackerRunning()) {
      setActivityUpdatedListener(pushActivitySummary)
      void startActivityTracker()
    } else if (!needed && isActivityTrackerRunning()) {
      stopActivityTracker()
      setActivityUpdatedListener(null)
    }
  }

  function recomputeServices(): void {
    if (!deps.hasService('notion')) {
      deps.setTasksCache([])
    } else if (!deps.getTasksCache().length) {
      void deps.refreshNotion(true)
    }

    if (!deps.hasService('temp-daemon')) {
      void isTempServiceRunning().then((running) => {
        if (running) void stopTempDaemon()
      })
    }

    syncActivityService()
    deps.syncCoursesService()
    deps.applyPowerMode(true)
  }

  async function enableWidget(id: string): Promise<boolean> {
    const def = await getWidgetDefinition(id)
    if (!def) return false
    if (deps.isEnabled(id)) return true

    deps.setConfig(await setWidgetEnabled(deps.getConfig(), id, true))

    openWindowFor(def)
    // popup widgets stay lazy until tray click

    recomputeServices()
    broadcastWidgetsChanged()
    return true
  }

  async function disableWidget(id: string): Promise<boolean> {
    const def = await getWidgetDefinition(id)
    if (!def) return false
    if (!deps.isEnabled(id)) return true

    deps.setConfig(await setWidgetEnabled(deps.getConfig(), id, false))

    const win = deps.windows[id]
    if (win && !win.isDestroyed()) {
      win.destroy()
    }
    delete deps.windows[id]

    recomputeServices()
    broadcastWidgetsChanged()
    return true
  }

  function setWidgetEnabledState(id: string, enabled: boolean): Promise<boolean> {
    return enabled ? enableWidget(id) : disableWidget(id)
  }

  async function bootEnabledWidgets(): Promise<void> {
    await getAllWidgetDefinitions()
    for (const d of getAllWidgetDefinitionsCached()) {
      if (!deps.isEnabled(d.id)) continue
      openWindowFor(d)
      // popup: lazy
    }
  }

  return {
    listCatalogWidgets,
    broadcastWidgetsChanged,
    enableWidget,
    disableWidget,
    setWidgetEnabledState,
    bootEnabledWidgets,
    recomputeServices,
    syncActivityService,
  }
}
