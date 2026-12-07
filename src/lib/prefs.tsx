import { createContext, useContext, useState, type ReactNode } from 'react'

// Per-browser display preferences. Storage can be unavailable (private windows), so it's best-effort.
export type Prefs = { accent: string; textSize: number; reduceMotion: boolean; simpleDates: boolean
  statementFormat: 'html' | 'csv'; statementShow: 'all' | 'paid' | 'unpaid'; statementColour: string; feeColours: boolean; emailVia: 'web' | 'desktop'; statementTerm: 'code' | 'name'; statementStudents: boolean
}

const DEFAULTS: Prefs = { accent: 'cherry', textSize: 100, reduceMotion: false, simpleDates: true, statementFormat: 'html', statementShow: 'all', statementColour: 'cherry', feeColours: true, emailVia: 'web', statementTerm: 'code', statementStudents: true }
const KEY = 'prefs'

function load(): Prefs {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }
  } catch {
    return DEFAULTS
  }
}

type Ctx = { prefs: Prefs; setPref: <K extends keyof Prefs>(key: K, value: Prefs[K]) => void }
const PrefsContext = createContext<Ctx | null>(null)

export function PrefsProvider({ children }: { children: ReactNode }) {
  const [prefs, setPrefs] = useState(load)
  const setPref: Ctx['setPref'] = (key, value) => {
    const next = { ...prefs, [key]: value }
    setPrefs(next)
    try { localStorage.setItem(KEY, JSON.stringify(next)) } catch { /* applied, just not remembered */ }
  }
  return <PrefsContext.Provider value={{ prefs, setPref }}>{children}</PrefsContext.Provider>
}

export const usePrefs = () => useContext(PrefsContext)!

// Simple: "2:24 PM October 15" (year only when it isn't this year). Full: the browser's default.
export function useDates() {
  const { simpleDates } = usePrefs().prefs
  const thisYear = (d: Date) => d.getFullYear() === new Date().getFullYear()
  const day = (iso: string) => {
    const d = new Date(iso)
    return simpleDates
      ? d.toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: thisYear(d) ? undefined : 'numeric' })
      : d.toLocaleDateString()
  }
  const time = (iso: string) => new Date(iso).toLocaleTimeString(undefined, simpleDates ? { hour: 'numeric', minute: '2-digit' } : undefined)
  const when = (iso: string) => (simpleDates ? `${time(iso)} ${day(iso)}` : new Date(iso).toLocaleString())
  return { when, day, time }
}
