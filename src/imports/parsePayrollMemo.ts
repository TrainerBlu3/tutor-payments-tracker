// A payroll memo pasted from Word/Excel (tab-separated): TUTOR NAME, ID, COURSE, INTAKE, <count>, ...
// The tutor's name and ID appear on their first row only; following rows with those cells blank are theirs too.
// COURSE is "ECON 115", "ENGL 100 d11" (a section) or "SOCW200A" (no space).
export type MemoRow = { instructor: string; tutor_id: string; subject: string; number: string; section: string; intake: string; count: number | null }

const ALIASES: Record<string, string> = { STATS: 'STAT' }

export function parsePayrollMemo(text: string): MemoRow[] {
  const out: MemoRow[] = []
  let instructor = '', tutorId = ''
  for (const line of text.split(/\r?\n/)) {
    const cells = line.split('\t').map((c) => c.trim())
    const course = (cells[2] ?? '').toUpperCase().match(/^([A-Z]+)\s*(\d+[A-Z]?)(?:\s+(D\d+))?$/)
    if (!course) continue // headers, titles, blank lines, totals
    if (cells[0]) { instructor = cells[0]; tutorId = cells[1] ?? '' }
    if (!instructor) continue
    const count = Number((cells[4] ?? '').replace(/[^\d.]/g, ''))
    out.push({
      instructor, tutor_id: tutorId, subject: ALIASES[course[1]] ?? course[1], number: course[2], section: course[3] ?? '',
      intake: (cells[3] ?? '').toUpperCase(), count: cells[4] && Number.isFinite(count) ? count : null,
    })
  }
  return out
}
