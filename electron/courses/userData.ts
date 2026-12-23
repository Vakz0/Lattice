/** App-side course user store, stored in userData/courses/user.json. */
import { app } from 'electron'
import path from 'node:path'
import { createCourseUserStoreAt } from './userStore'

export function courseUserDataPath(): string {
  return path.join(app.getPath('userData'), 'courses', 'user.json')
}

/** What was last exchanged with the Notion sync database (per PC). */
export function courseSyncStatePath(): string {
  return path.join(app.getPath('userData'), 'courses', 'sync.json')
}

export function createCourseUserStore() {
  return createCourseUserStoreAt(courseUserDataPath)
}
