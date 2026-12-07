// Rows of Banner's "Multi-Class List" report (.xlsx) -> class_list_rows, plus the report's "Data as of" time.
// Two layouts: one with First/Last Name and Start/End Date; the "Tutor payments" one with a single "Last, First" Name,
// no dates (the database takes them from the Course offerings report) and Course Attributes that tag vocational courses.
// Waitlisted students aren't enrolled, so they're left out. Only whether a learner completed (Final Grade above 0) is kept,
// never the grade itself; W, SD, blanks and other non-numbers don't count.
export type ClassListRow = {
  term: string; crn: string; subject: string; number: string; title: string; section: string
  student_id: string; first_name: string; last_name: string; email: string; start_date: string | null; end_date: string | null
  vocational: boolean; completed: boolean; registration_code: string
}

import { DAY, day, rejectBadRows, termProblem } from './parseOfferings.ts'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

// "(Data as of 14-Oct-2026 07:03:51 AM)" -> "2026-10-14T07:03:51" (Pacific local time; the database applies the zone).
export function parseAsOf(title: string) {
  const m = title.match(/as of (\d{1,2})-(\w{3})-(\d{4}) (\d{1,2}):(\d{2}):(\d{2}) ?(AM|PM)/i)
  if (!m) throw new Error('The report title has no "Data as of" date. Is this the Multi-Class List report?')
  const [, d, mon, y, h, min, s, ampm] = m
  const month = MONTHS.indexOf(mon[0].toUpperCase() + mon.slice(1, 3).toLowerCase()) + 1
  const hour = (Number(h) % 12) + (ampm.toUpperCase() === 'PM' ? 12 : 0)
  const pad = (n: number | string) => String(n).padStart(2, '0')
  return `${y}-${pad(month)}-${pad(d)}T${pad(hour)}:${min}:${s}`
}

export function parseClassList(rows: unknown[][]): { asOf: string; hasGrades: boolean; rows: ClassListRow[] } {
  const asOf = parseAsOf(String(rows[0]?.[0] ?? ''))
  if (asOf < '2020' || Date.parse(asOf) > Date.now() + 2 * DAY) throw new Error(`The report says "Data as of" ${asOf.slice(0, 10)}, which can't be right.`)
  const at = rows.findIndex((r) => String(r[0] ?? '').trim() === 'Term')
  if (at < 0) throw new Error('No header row starting with "Term". Is this the Multi-Class List report?')
  const col = Object.fromEntries(rows[at].map((h, i) => [String(h ?? '').trim(), i]))
  for (const need of ['CRN', 'Student ID']) if (!(need in col)) throw new Error(`The report has no "${need}" column.`)
  const get = (r: unknown[], name: string) => (name in col ? String(r[col[name]] ?? '').trim() : '')
  const hasGrades = 'Final Grade' in col
  return {
    asOf,
    hasGrades,
    rows: rejectBadRows(rows.slice(at + 1).flatMap((r) => {
      const [last, first] = get(r, 'Name').split(/,\s*/)
      const o = {
        term: get(r, 'Term'), crn: get(r, 'CRN'), subject: get(r, 'Subj'), number: get(r, 'Number'), title: get(r, 'Course Title'),
        section: get(r, 'Section'), student_id: get(r, 'Student ID'),
        first_name: get(r, 'First Name') || first || '', last_name: get(r, 'Last Name') || last || '', email: get(r, 'Email'),
        start_date: day(r[col['Start Date']]) || null, end_date: day(r[col['End Date']]) || null,
        vocational: /\bvoc/i.test(get(r, 'Course Attributes Description')),
        completed: /^\d+(\.\d+)?$/.test(get(r, 'Final Grade')) && Number(get(r, 'Final Grade')) > 0,
        registration_code: get(r, 'Registration Code'), // the database keeps only registered codes (AU, IR, PR, RE)
      }
      return o.term && o.crn && o.student_id && !get(r, 'Wait List') ? [o] : []
    }), // The whole-college list has real oddities (Fall sections starting in January), so only hard errors are refused here;
      // the start-date window is checked on the DE offerings, where payment dates come from.
      (o) => termProblem(o.term, null, null, asOf) || (o.start_date && o.end_date && o.end_date < o.start_date ? `ends ${o.end_date}, before it starts (${o.start_date})` : ''), (o) => `CRN ${o.crn}, student ${o.student_id}`),
  }
}

// Warnings shown before a class list is saved (it can still be uploaded): the wrong term, an export older than what's
// already there, a big drop in learners, or DE courses with nobody in the file (an Argos filter that cut too much).
export function classListWarnings(p: {
  asOf: string; terms: string[]; selectedTerm: string | null; registered: number; missing: string[]
  latest: { as_of: string; enrolments: number; label: string } | null
}) {
  const w: string[] = []
  if (p.terms.length > 1) w.push(`This file has ${p.terms.length} terms (${p.terms.join(', ')}); only one is expected.`)
  if (p.selectedTerm && p.terms.length && !p.terms.includes(p.selectedTerm))
    w.push(`This file is for term ${p.terms.join(', ')}, but the page is showing ${p.selectedTerm}.`)
  if (p.latest && Date.parse(p.asOf) === Date.parse(p.latest.as_of))
    w.push(`A class list with this same "Data as of" time (${p.latest.label}) is already uploaded; this is likely the same file again.`)
  if (p.latest && Date.parse(p.asOf) < Date.parse(p.latest.as_of))
    w.push(`This export is older than the newest class list already uploaded (${p.latest.label}).`)
  if (p.latest && p.registered < p.latest.enrolments * 0.9)
    w.push(`${p.registered} registrations: ${p.latest.enrolments - p.registered} fewer (−${Math.round(100 * (1 - p.registered / p.latest.enrolments))}%) than the list as of ${p.latest.label}. Check the export's filter.`)
  if (p.missing.length)
    w.push(`${p.missing.length} DE course${p.missing.length === 1 ? ' has' : 's have'} no registrations in this file: ${p.missing.slice(0, 8).join(', ')}${p.missing.length > 8 ? ', …' : ''}. A filter may have cut them off.`)
  return w
}
