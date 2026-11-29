import { useEffect, useState } from 'react'
import type { CoursesState, PublicConfig } from '../../../shared/types'
import { ButtonSpinner } from '../Spinner'

function formatFetchedAt(iso: string | null): string | null {
  if (!iso) return null
  return new Date(iso).toLocaleString('fr-FR', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })
}

/**
 * Emploi du temps (iCal / ADE). The feed URL embeds a private token: it is
 * write-only here — the UI only ever sees the host and the import status.
 */
export function CatalogCoursesSettings({
  config,
  busy,
  onConfigChange,
  onMessage,
}: {
  config: PublicConfig
  busy: boolean
  onConfigChange: (cfg: PublicConfig) => void
  onMessage: (message: string | null) => void
}) {
  const [urlDraft, setUrlDraft] = useState('')
  const [action, setAction] = useState<'save' | 'refresh' | 'remove' | null>(null)
  const [state, setState] = useState<CoursesState | null>(null)
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null)

  useEffect(() => {
    void window.lattice.getCourses().then(setState).catch(() => undefined)
    return window.lattice.onCoursesUpdated(setState)
  }, [])

  const disabled = busy || action !== null
  const upcoming = state ? state.events.filter((e) => e.end > new Date().toISOString()).length : 0
  const fetchedAt = formatFetchedAt(state?.fetchedAt ?? null)

  async function run(kind: 'save' | 'remove', icalUrl: string) {
    setAction(kind)
    setResult(null)
    onMessage(null)
    try {
      const res = await window.lattice.saveCoursesSettings({ icalUrl })
      setState(res.state)
      setResult({ ok: res.ok, text: res.message })
      if (res.ok) {
        setUrlDraft('')
        onConfigChange(await window.lattice.getConfig())
      }
    } catch (err) {
      setResult({ ok: false, text: String(err) })
    } finally {
      setAction(null)
    }
  }

  async function refresh() {
    setAction('refresh')
    setResult(null)
    try {
      const next = await window.lattice.refreshCourses()
      setState(next)
      setResult(
        next.error
          ? { ok: false, text: next.error }
          : { ok: true, text: `Emploi du temps à jour · ${next.events.length} cours.` },
      )
    } finally {
      setAction(null)
    }
  }

  return (
    <section className="catalog-settings-card">
      <h2 className="catalog-settings-title">Emploi du temps</h2>
      <p className="catalog-settings-hint">
        Collez le lien iCal de votre emploi du temps (ADE : <em>Export agenda → Lien</em>, ou
        n’importe quel flux <code>.ics</code>). Les cours apparaissent dans le Calendrier et dans la
        barre des tâches. Le lien contient un jeton personnel : il reste dans <code>config.json</code>{' '}
        et n’est jamais réaffiché.
      </p>

      <div
        className="catalog-notion-status"
        data-state={config.coursesConfigured && !state?.error ? 'ok' : 'warn'}
      >
        <span>
          {config.coursesConfigured
            ? state?.error
              ? 'Dernier import en échec'
              : 'Connecté'
            : 'Non configuré'}
        </span>
        {config.coursesHost ? (
          <span className="catalog-notion-token-hint">Source : {config.coursesHost}</span>
        ) : null}
        {config.coursesConfigured && state ? (
          <span className="catalog-notion-token-hint">
            {upcoming} cours à venir{fetchedAt ? ` · mis à jour le ${fetchedAt}` : ''}
          </span>
        ) : null}
      </div>

      <label className="catalog-field">
        <span className="catalog-field-label">
          Lien iCal{config.coursesConfigured ? ' (laisser vide pour conserver)' : ''}
        </span>
        <input
          type="password"
          className="catalog-input catalog-input-wide"
          autoComplete="off"
          spellCheck={false}
          placeholder={
            config.coursesConfigured ? '••••••••••••••••' : 'https://ade-outils.insa-lyon.fr/ADE-Cal:…'
          }
          value={urlDraft}
          disabled={disabled}
          onChange={(e) => setUrlDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && urlDraft.trim()) void run('save', urlDraft)
          }}
        />
      </label>

      <div className="catalog-settings-actions">
        {config.coursesConfigured ? (
          <>
            <button
              type="button"
              className="catalog-detail-cta catalog-detail-cta-secondary"
              disabled={disabled}
              onClick={() => void run('remove', '')}
            >
              {action === 'remove' ? <ButtonSpinner label="Suppression…" /> : 'Retirer'}
            </button>
            <button
              type="button"
              className="catalog-detail-cta catalog-detail-cta-secondary"
              disabled={disabled}
              onClick={() => void refresh()}
            >
              {action === 'refresh' ? <ButtonSpinner label="Import…" /> : 'Actualiser'}
            </button>
          </>
        ) : null}
        <button
          type="button"
          className="catalog-detail-cta"
          disabled={disabled || !urlDraft.trim()}
          onClick={() => void run('save', urlDraft)}
        >
          {action === 'save' ? <ButtonSpinner label="Import…" /> : 'Importer'}
        </button>
      </div>
      {result ? (
        <p className="catalog-notion-test-msg" data-ok={result.ok}>
          {result.text}
        </p>
      ) : null}
    </section>
  )
}
