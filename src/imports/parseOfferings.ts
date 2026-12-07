// Rows of Banner's "Course Summary" report (DE Course Offerings .xlsx) -> course_offerings rows.
// Title lines come first; the header row is the one starting with "Term".
export type Offering = {
  term: string; crn: string; subject: string; course: string; section: string; instructor: string; dept: string
  start_date: string; end_date: string; registrar_enrolled: number | null
}

export const day = (v: unknown) =>
  v instanceof Date ? v.toISOString().slice(0, 10) : /^\d{4}-\d{2}-\d{2}/.test(String(v)) ? String(v).slice(0, 10) : ''

// Sanity checks so a typo'd term or a date in the wrong year can't slip into a payment. Returns what's wrong, or ''.
// Banner terms are YYYY10 (Jan), YYYY20 (May), YYYY30 (Sep); a course should start within ~6 weeks before to 4 months
// after its term begins, end after it starts, and run under 13 months.
export const DAY = 864e5
export function termProblem(term: string, start?: string | null, end?: string | null, asOf?: string) {
  const m = term.match(/^(20\d\d)(10|20|30)$/)
  if (!m) return `term "${term}" isn't a Banner term like 202630`
  const first = Date.parse(`${m[1]}-${{ '10': '01', '20': '05', '30': '09' }[m[2]]}-01`)
  if (asOf && first - Date.parse(asOf.slice(0, 10)) > 183 * DAY) return `term ${term} is over 6 months after the report date`
  if (!start) return ''
  const s = Date.parse(start)
  if (s < first - 45 * DAY || s > first + 120 * DAY) return `term ${term} but the course starts ${start}`
  if (end && end < start) return `ends ${end}, before it starts (${start})`
  if (end && Date.parse(end) - s > 395 * DAY) return `ends ${end}, over a year after it starts (${start})`
  return ''
}

// Throws one message listing the first few bad rows, so a faulty file is refused whole rather than half-imported.
export function rejectBadRows<T>(rows: T[], problem: (r: T) => string, label: (r: T) => string) {
  const bad = rows.flatMap((r) => { const p = problem(r); return p ? [`${label(r)}: ${p}`] : [] })
  if (bad.length) throw new Error(`${bad.length} row${bad.length === 1 ? '' : 's'} with a bad term or date, so nothing was uploaded. ${bad.slice(0, 3).join('; ')}${bad.length > 3 ? '; …' : ''}`)
  return rows
}

export function parseOfferings(rows: unknown[][]): Offering[] {
  const at = rows.findIndex((r) => String(r[0] ?? '').trim() === 'Term')
  if (at < 0) throw new Error('No header row starting with "Term". Is this the Course Summary report?')
  const col = Object.fromEntries(rows[at].map((h, i) => [String(h ?? '').trim(), i]))
  for (const need of ['CRN', 'Start Date', 'End Date']) if (!(need in col)) throw new Error(`The report has no "${need}" column.`)
  if ('Student ID' in col) throw new Error('This file lists students, so it looks like a class list. Use the Class list upload for it.')
  const get = (r: unknown[], name: string) => String(r[col[name]] ?? '').trim()
  return rejectBadRows(rows.slice(at + 1).flatMap((r) => {
    const o = {
      term: get(r, 'Term'), crn: get(r, 'CRN'), subject: get(r, 'Subj'), course: get(r, 'Course'), section: get(r, 'Section'),
      instructor: get(r, 'Instructor'), dept: get(r, 'Dept'),
      start_date: day(r[col['Start Date']]), end_date: day(r[col['End Date']]),
      registrar_enrolled: get(r, 'Enrolled') === '' ? null : Number(get(r, 'Enrolled')),
    }
    return o.term && o.crn && o.start_date && o.end_date ? [o] : []
  }), (o) => termProblem(o.term, o.start_date, o.end_date), (o) => `CRN ${o.crn}`)
}
