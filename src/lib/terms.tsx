import { useEffect, useState } from 'react'
import { Select } from '@mantine/core'
import { supabase } from './supabase.ts'

// Banner terms: 202630 = Fall 2026 (Sep), 202710 = Winter 2027 (Jan), 202720 = Spring/Summer 2027 (May).
const SEASONS: Record<string, string> = { '10': 'Winter', '20': 'Spring/Summer', '30': 'Fall' }
export const seasonName = (t: string) => (SEASONS[t.slice(4)] ? `${SEASONS[t.slice(4)]} ${t.slice(0, 4)}` : t) // "Fall 2026"
export const termName = (t: string) => (SEASONS[t.slice(4)] ? `${SEASONS[t.slice(4)]} ${t.slice(0, 4)} (${t})` : t)

export type Term = { term: string; archived: boolean; has_base: boolean; latest_as_of: string }

// Term picker over the terms seen in uploaded class lists; picks the newest unarchived term when none is chosen.
export function TermSelect({ value, onChange }: { value: string | null; onChange: (term: string) => void }) {
  const [terms, setTerms] = useState<Term[] | null>(null)
  useEffect(() => {
    supabase.rpc('payment_terms').then(({ data }) => {
      const list = (data ?? []) as Term[]
      setTerms(list)
      if (!value && list.length) onChange((list.find((t) => !t.archived) ?? list[0]).term)
    })
  }, [])
  if (!terms?.length) return null
  return (
    <Select aria-label="Term" w={240} value={value} allowDeselect={false} onChange={(t) => t && onChange(t)}
      data={terms.map((t) => ({ value: t.term, label: termName(t.term) + (t.archived ? ' · archived' : '') }))} />
  )
}
