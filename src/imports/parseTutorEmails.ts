// The office's list of tutors and email addresses (.xlsx): two columns, name and email, header row optional.
// Names come as "First Last" or "Last, First"; payments use the payroll memo's "LAST, FIRST". Both reduce to the same key.
export type TutorEmail = { name_key: string; name: string; email: string }

// "David Aspen", "ASPEN, DAVID" and "Aspen,  David" -> "aspen, david". Without a comma the last word is the surname.
// ponytail: a two-word surname written "First Last Last" keys on the final word only; such names show up as unmatched
// after import and can be fixed in the list as "Last Last, First".
export function nameKey(name: string) {
  const s = name.trim().replace(/\s+/g, ' ').toLowerCase()
  if (s.includes(',')) {
    const [last, first] = s.split(/\s*,\s*/)
    return `${last}, ${first ?? ''}`.trim()
  }
  const words = s.split(' ')
  return words.length < 2 ? s : `${words.at(-1)}, ${words.slice(0, -1).join(' ')}`
}

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

export function parseTutorEmails(rows: unknown[][]): { tutors: TutorEmail[]; skipped: string[] } {
  const tutors: TutorEmail[] = [], skipped: string[] = []
  for (const r of rows) {
    const cells = r.map((c) => String(c ?? '').trim()).filter(Boolean)
    if (cells.length === 0) continue
    const email = cells.find((c) => EMAIL.test(c))
    const name = cells.find((c) => c !== email && !c.includes('@'))
    if (!email || !name) {
      if (!/name|email/i.test(cells.join(' '))) skipped.push(cells.join(' | ')) // a header row is fine to skip quietly
      continue
    }
    tutors.push({ name_key: nameKey(name), name, email: email.toLowerCase() })
  }
  return { tutors, skipped }
}

// The email for a payment's instructor name: the same name, or else the only listed tutor with that surname and first
// initial (catches nicknames: Joe/Joseph, Tim/Timothy, Jim/James). Undefined if there's none, or more than one candidate.
// The saved entry a name matches: same key, or the only same-surname entry with the same first initial (Joe/Joseph).
export function tutorFor<T extends { name_key: string }>(name: string, list: T[]): T | undefined {
  const key = nameKey(name)
  const exact = list.find((t) => t.name_key === key)
  if (exact) return exact
  const [last, first = ''] = key.split(', ')
  const near = list.filter((t) => { const [l, f = ''] = t.name_key.split(', '); return l === last && f[0] === first[0] })
  return near.length === 1 ? near[0] : undefined
}

export function emailFor(name: string, list: { name_key: string; email: string }[]) {
  return tutorFor(name, list)?.email
}
