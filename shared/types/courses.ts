/** Emploi du temps (flux iCal, ex. ADE INSA). */

/** Type de séance ADE : CM, TD, TP, EV (évaluation), PR (projet), EDT (créneau)… */
export type CourseKind = string

export interface CourseEvent {
  /** UID iCal (stable entre deux exports). */
  id: string
  /** Début ISO 8601 (UTC, suffixe Z). */
  start: string
  /** Fin ISO 8601 (UTC, suffixe Z). */
  end: string
  /** Nom lisible du cours (ex. « Physique 1 »). */
  title: string
  /** Code matière court (ex. `PH-AV1`), null si inconnu. */
  code: string | null
  kind: CourseKind | null
  /** Salle telle qu’affichée (préfixe numérique ADE retiré). */
  location: string | null
  teachers: string[]
  /** Précision libre (ex. « QCM », « gr32 amphi Coriolis »). */
  note: string | null
  /** Créneau réservé (EPS, LV…) sans cours réel associé. */
  isSlot: boolean
  /** Tâche Notion rattachée à ce créneau (ex. l’éval qui correspond au rendu). */
  taskId?: string | null
  /** Créneau ajouté à la main dans Lattice (pas dans le flux ADE). */
  isCustom?: boolean
  /** Créneau ADE modifié localement (titre, type, horaires…). */
  edited?: boolean
  /** Séance marquée comme faite (suivi des révisions). */
  done?: boolean
}

/** Modification locale d’un créneau ADE (clé = id/UID). Champs absents = valeur ADE. */
export interface CourseEdit {
  title?: string
  kind?: CourseKind | null
  location?: string | null
  note?: string | null
  start?: string
  end?: string
  taskId?: string | null
  done?: boolean
  /** Masquer ce créneau. */
  hidden?: boolean
}

/** Ce que l’utilisateur ajoute ou modifie localement — jamais renvoyé à ADE. */
export interface CourseUserData {
  edits: Record<string, CourseEdit>
  custom: CourseEvent[]
  /** Dernier changement (ms) par id ; un id sans créneau ni modif = supprimé. */
  stamps?: Record<string, number>
}

export interface CourseEventInput {
  start: string
  end: string
  title: string
  kind?: CourseKind | null
  location?: string | null
  note?: string | null
  taskId?: string | null
  done?: boolean
}

/** Mise à jour depuis l’éditeur : `id` d’un créneau ADE ou ajouté. */
export interface UpdateCourseEventPayload {
  id: string
  patch: CourseEventInput
}

export interface CourseMutationResult {
  ok: boolean
  message?: string
  state: CoursesState
}

export interface CoursesSettings {
  /** URL iCal privée (contient un jeton) — jamais renvoyée à l’UI. */
  icalUrl?: string
  /** Base Notion qui synchronise les créneaux entre plusieurs PC (URL ou ID). */
  syncDatabaseId?: string
}

export interface CoursesSyncStatus {
  /** ISO de la dernière synchro réussie. */
  lastSyncAt: string | null
  error: string | null
}

export interface CoursesState {
  configured: boolean
  events: CourseEvent[]
  /** ISO du dernier import réussi. */
  fetchedAt: string | null
  error: string | null
  /** Synchro Notion des créneaux ; null = désactivée. */
  sync: CoursesSyncStatus | null
}

export interface SaveCoursesSyncPayload {
  /** URL ou ID de la base ; chaîne vide = arrêter la synchro. */
  databaseId: string
}

export interface SaveCoursesSettingsPayload {
  /** Nouvelle URL ; chaîne vide = retirer l’emploi du temps. */
  icalUrl: string
}

export interface SaveCoursesSettingsResult {
  ok: boolean
  message: string
  state: CoursesState
}
