/** Config app, fenêtres, réglages publics. */

import type { WidgetState } from '../widget'
import type { CoursesSettings } from './courses'
import type {
  ProjectSourceConfig,
  TaskPropertyMapping,
  TaskSourceFilters,
} from './notion'

export interface UpdatesConfig {
  /** Télécharge les MAJ en arrière-plan et notifie Windows quand c’est prêt. */
  autoDownload: boolean
  lastCheckedAt?: string
}

export interface WindowBounds {
  x?: number
  y?: number
  width?: number
  height?: number
}

export interface AppConfig {
  notionToken: string
  databaseId: string
  properties: TaskPropertyMapping
  filters: TaskSourceFilters
  /**
   * Secondary task databases merged into Calendar/Tasks.
   * With `projectPageId` + `relationProperty`: filtered by project relation.
   * Without: entire database is merged (e.g. a second personal task list).
   */
  projectSources?: ProjectSourceConfig[]
  refreshIntervalSeconds: number
  launchAtStartup: boolean
  demoMode: boolean
  /** Activation par widget (catalogue). Absent → migration legacy. */
  widgets?: Record<string, WidgetState>
  /** Positions / tailles des fenêtres par id de widget */
  windows?: Record<string, WindowBounds>
  updates?: UpdatesConfig
  /** Emploi du temps iCal (ADE…). */
  courses?: CoursesSettings
}

export interface PublicConfig {
  refreshIntervalSeconds: number
  demoMode: boolean
  configPath: string
  launchAtStartup: boolean
  /** True when a non-placeholder token and database id are stored. */
  notionConfigured: boolean
  /** Masked hint only — never the raw secret. */
  notionTokenStored: boolean
  databaseId: string
  properties: TaskPropertyMapping
  filters: TaskSourceFilters
  /** Secondary sources count (edited via config.json). */
  projectSourcesCount: number
  updates: UpdatesConfig
  /** True when a timetable feed URL is stored (the URL itself stays private). */
  coursesConfigured: boolean
  /** Host of the stored feed (ex. `ade-outils.insa-lyon.fr`), for display only. */
  coursesHost: string | null
  /** Notion database syncing slots between PCs (empty = off). */
  coursesSyncDatabaseId: string
}
