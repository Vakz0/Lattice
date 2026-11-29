import { contextBridge } from 'electron'
import { createActivityApi } from './preload/activityApi'
import { createCatalogApi } from './preload/catalogApi'
import { createConfigApi, createShellApi } from './preload/configApi'
import { createCoursesApi } from './preload/coursesApi'
import { createEventsApi } from './preload/eventsApi'
import { createTasksApi } from './preload/tasksApi'
import { createTaskbarApi } from './preload/taskbarApi'
import { createUpdatesApi } from './preload/updatesApi'
import { createWidgetWindowApi } from './preload/widgetWindowApi'

const api = {
  ...createTasksApi(),
  ...createConfigApi(),
  ...createCatalogApi(),
  ...createShellApi(),
  ...createActivityApi(),
  ...createUpdatesApi(),
  ...createEventsApi(),
  ...createWidgetWindowApi(),
  ...createCoursesApi(),
  ...createTaskbarApi(),
}

contextBridge.exposeInMainWorld('lattice', api)

export type LatticeApi = typeof api
