import { registerActivityIpc } from './activityIpc'
import { registerConfigIpc } from './configIpc'
import { registerCoursesIpc } from './coursesIpc'
import { registerTaskbarIpc } from './taskbarIpc'
import { registerFocusIpc } from './focusIpc'
import { registerNotionIpc } from './notionIpc'
import { registerStatsIpc } from './statsIpc'
import { registerUpdatesIpc } from './updatesIpc'
import { registerWidgetsIpc } from './widgetsIpc'
import { registerWidgetWindowIpc } from './widgetWindowIpc'
import type { IpcDeps } from './types'

export type { IpcDeps } from './types'

export function registerAllIpc(deps: IpcDeps): void {
  registerNotionIpc(deps)
  registerConfigIpc(deps)
  registerWidgetsIpc(deps)
  registerWidgetWindowIpc(deps)
  registerStatsIpc(deps)
  registerActivityIpc(deps)
  registerFocusIpc(deps)
  registerCoursesIpc(deps)
  registerTaskbarIpc(deps)
  registerUpdatesIpc()
}
