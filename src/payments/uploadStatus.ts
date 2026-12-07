export type UploadStatus = { state: 'done' | 'next' | 'waiting'; text: string }

// What the two upload controls say: which report is in place for the term being worked on, and which comes next.
// Term codes sort by date. A term only reaches the term menu with its first class list, so offerings for a newer term
// that has none yet mean the office is starting that term, and it takes over from the term on screen.
export function uploadStatus({ offerings, listTerms, selected, latestList, termName, when }: {
  offerings: Record<string, number> // courses per term
  listTerms: string[] // terms that already have a class list
  selected: string | null
  latestList: string | null // "Data as of" of the selected term's newest class list
  termName: (term: string) => string
  when: (date: string) => string
}): { offerings: UploadStatus; classList: UploadStatus } {
  const starting = Object.keys(offerings).filter((t) => !listTerms.includes(t) && (!selected || t > selected)).sort().at(-1)
  const term = starting ?? selected
  const courses = term ? offerings[term] : undefined
  const list = selected && latestList
    ? { state: 'done', text: when(latestList) } as const
    : null
  if (!courses) return {
    offerings: { state: 'next', text: term ? `Upload this first for ${termName(term)}` : 'Upload this first' },
    classList: list ?? { state: 'waiting', text: 'After Course offerings' },
  }
  return {
    offerings: { state: 'done', text: `${courses} course${courses === 1 ? '' : 's'}${starting ? ` for ${termName(term!)}` : ''}` },
    classList: starting || !list ? { state: 'next', text: `Upload next for ${termName(term!)}` } : list,
  }
}
