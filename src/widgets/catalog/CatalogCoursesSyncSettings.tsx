import { useEffect, useState } from 'react'
import type { CoursesState, PublicConfig } from '../../../shared/types'
import { ButtonSpinner } from '../Spinner'

/** Synchro des créneaux entre plusieurs PC via une base Notion. */
export function CatalogCoursesSyncSettings({
  config,
  busy,
  onConfigChange,
}: {
  config: PublicConfig
  busy: boolean
  onConfigChange: (cfg: PublicConfig) => void
}) {
  const active = config.coursesSyncDatabaseId
  const [draft, setDraft] = useState(active)
  const [action, setAction] = useState<'save' | 'stop' | null>(null)
  const [sync, setSync] = useState<CoursesState['sync']>(null)
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null)

  useEffect(() => {
    void window.lattice
      .getCourses()
      .then((state) => setSync(state.sync))
      .catch(() => undefined)
    return window.lattice.onCoursesUpdated((state) => setSync(state.sync))
  }, [])

  const disabled = busy || action !== null

  async function run(kind: 'save' | 'stop', databaseId: string) {
    setAction(kind)
    setResult(null)
    try {
      const res = await window.lattice.saveCoursesSync({ databaseId })
      setSync(res.state.sync)
      setResult({ ok: res.ok, text: res.message })
      if (res.ok) {
        const next = await window.lattice.getConfig()
        setDraft(next.coursesSyncDatabaseId)
        onConfigChange(next)
      }
    } catch (err) {
      setResult({ ok: false, text: String(err) })
    } finally {
      setAction(null)
    }
  }

  return (
    <section className="catalog-settings-card">
      <h2 className="catalog-settings-title">Synchro des créneaux</h2>
      <p className="catalog-settings-hint">
        Retrouvez vos créneaux et vos modifications de cours sur plusieurs PC. Créez une base Notion
        vide, ajoutez-y l’intégration Lattice (<em>••• → Connexions</em>), puis collez le même lien sur
        chaque PC.
      </p>

      <div className="catalog-notion-status" data-state={active && !sync?.error ? 'ok' : 'warn'}>
        <span>{active ? (sync?.error ? 'Dernière synchro en échec' : 'Activée') : 'Désactivée'}</span>
        {active && sync?.error ? <span className="catalog-notion-token-hint">{sync.error}</span> : null}
        {active && sync?.lastSyncAt ? (
          <span className="catalog-notion-token-hint">
            Dernière synchro à{' '}
            {new Date(sync.lastSyncAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}
          </span>
        ) : null}
      </div>

      <label className="catalog-field">
        <span className="catalog-field-label">Lien de la base Notion</span>
        <input
          type="text"
          className="catalog-input catalog-input-wide"
          autoComplete="off"
          spellCheck={false}
          placeholder="https://www.notion.so/…"
          value={draft}
          disabled={disabled}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && draft.trim()) void run('save', draft)
          }}
        />
      </label>

      <div className="catalog-settings-actions">
        {active ? (
          <button
            type="button"
            className="catalog-detail-cta catalog-detail-cta-secondary"
            disabled={disabled}
            onClick={() => void run('stop', '')}
          >
            {action === 'stop' ? <ButtonSpinner label="Arrêt…" /> : 'Arrêter'}
          </button>
        ) : null}
        <button
          type="button"
          className="catalog-detail-cta"
          disabled={disabled || !draft.trim()}
          onClick={() => void run('save', draft)}
        >
          {action === 'save' ? <ButtonSpinner label="Synchro…" /> : 'Synchroniser'}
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
