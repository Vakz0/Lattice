/** Build PublicConfig from the live AppConfig (never exposes the raw token). */
import {
  getConfigPath,
  getUpdatesConfig,
  hasValidNotionCredentials,
} from '../config'
import type { AppConfig, PublicConfig } from '../../shared/types'

function feedHost(url: string | undefined): string | null {
  if (!url?.trim()) return null
  try {
    return new URL(url).host
  } catch {
    return null
  }
}

export function toPublicConfig(config: AppConfig): PublicConfig {
  return {
    refreshIntervalSeconds: config.refreshIntervalSeconds,
    demoMode: config.demoMode,
    configPath: getConfigPath(),
    launchAtStartup: config.launchAtStartup,
    notionConfigured: hasValidNotionCredentials(config),
    notionTokenStored: Boolean(config.notionToken?.trim()),
    databaseId: config.databaseId ?? '',
    properties: { ...config.properties },
    filters: {
      hideCompleted: config.filters.hideCompleted,
      completedStatusValues: [...(config.filters.completedStatusValues ?? [])],
    },
    projectSourcesCount: config.projectSources?.length ?? 0,
    updates: getUpdatesConfig(config),
    coursesConfigured: Boolean(config.courses?.icalUrl?.trim()),
    coursesHost: feedHost(config.courses?.icalUrl),
    coursesSyncDatabaseId: config.courses?.syncDatabaseId ?? '',
  }
}
