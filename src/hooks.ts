import { useEffect, useState } from 'react'
import type { NotionTask, PublicConfig } from './vite-env'

export function useTasks() {
  const [tasks, setTasks] = useState<NotionTask[]>([])
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [config, setConfig] = useState<PublicConfig | null>(null)

  useEffect(() => {
    let alive = true
    const api = window.lattice

    void (async () => {
      try {
        const [initial, cfg] = await Promise.all([api.getTasks(), api.getConfig()])
        if (!alive) return
        setTasks(initial)
        setConfig(cfg)
      } catch (err) {
        if (alive) setError(String(err))
      } finally {
        if (alive) setLoading(false)
      }
    })()

    const offTasks = api.onTasksUpdated((next) => {
      setTasks(next)
      setError(null)
    })
    const offErr = api.onTasksError((message) => setError(message))

    return () => {
      alive = false
      offTasks()
      offErr()
    }
  }, [])

  const refresh = async () => {
    setLoading(true)
    try {
      const next = await window.lattice.refreshTasks()
      setTasks(next)
      setError(null)
    } catch (err) {
      setError(String(err))
    } finally {
      setLoading(false)
    }
  }

  /** Re-reads the main-process cache (no Notion call) — for windows that miss pushes. */
  const reload = async () => {
    try {
      const [next, cfg] = await Promise.all([window.lattice.getTasks(), window.lattice.getConfig()])
      setTasks(next)
      setConfig(cfg)
      setError(null)
    } catch (err) {
      setError(String(err))
    }
  }

  return { tasks, error, loading, config, refresh, reload }
}

export function startOfWeek(date: Date): Date {
  const d = new Date(date)
  d.setHours(0, 0, 0, 0)
  const day = d.getDay()
  const diff = day === 0 ? -6 : 1 - day
  d.setDate(d.getDate() + diff)
  return d
}

export function addDays(date: Date, days: number): Date {
  const d = new Date(date)
  d.setDate(d.getDate() + days)
  return d
}

export { toIsoDate, todayKey } from '../shared/dates'

export function formatFrShortDate(iso: string | null): string {
  if (!iso) return 'Sans date'
  const d = new Date(iso + 'T12:00:00')
  return d.toLocaleDateString('fr-FR', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  })
}
