import Papa from 'papaparse'
import { notifications } from '@mantine/notifications'
import { amountFor, instructorMemosHtml, statementCsv, type MemoLine, type StatementStyle } from './payrollMemo.ts'
import { printLayout, payrollSheets } from './payrollWorkbook.ts'

// Per term: a base list (payment 1, everyone enrolled), then new-learner payments compared against the base and every
// earlier payment, completion payments (Final Grade above 0), and a semester view per instructor. Rules: supabase/migrations/20261014010000_pay_runs.sql and
// 20261014060000_base_lists.sql.
export type Student = { student_id: string; name: string; code?: string | null }
export type Course = {
  report_id: string; as_of: string; term: string; crn: string; subject: string; number: string; section: string; title: string
  start_date: string; payable_from: string; payable: boolean; instructor: string; instructor_source: 'directory' | 'banner' | 'brightspace' | null
  tutor_id: string | null; intake: string | null
  kind: 'faculty' | 'vocational' | 'completion' | 'completion_vocational'; rate: number | null; enrolled: number; students: Student[]
}
export type Term = { term: string; archived: boolean; has_base: boolean; latest_as_of: string }
export type Run = { id: string; created_at: string; kind: 'base' | 'new_learners' | 'completion'; report_id: string; report: { as_of: string } }
export type Upload = { id: string; as_of: string; has_grades: boolean; enrolments: number }
export type Trail = { run_id: string; instructor: string; paid: boolean; at: string; by_name: string | null }
export type RunCourse = {
  instructor: string; paid: boolean; crn: string; subject: string; number: string; section: string; start_date: string
  kind: string; rate: number; students: number; amount: number; tutor_id: string | null; intake: string | null
}

export const UNKNOWN = 'Unknown instructor'
export const fail = (title: string, e: { message: string }) =>
  notifications.show({ color: 'red', title, message: e.message, autoClose: false })
export const money = (n: number) => '$' + n.toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
export const code = (c: { subject: string; number: string; section: string }) => `${c.subject} ${c.number} ${c.section}`
export const byName = (a: string, b: string) => Number(a === UNKNOWN) - Number(b === UNKNOWN) || a.localeCompare(b)
export const amount = (c: Course) => (c.rate === null ? null : amountFor(c.students.length, Number(c.rate)))
export const payable = (courses: Course[]) => courses.filter((c) => c.payable && c.students.length > 0)
export const sum = <T,>(xs: T[], f: (x: T) => number) => xs.reduce((s, x) => s + f(x), 0)


export function download(text: string, name: string, type = 'text/csv') {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([text], { type }))
  link.download = name
  link.click()
  URL.revokeObjectURL(link.href)
}

export type KindedLine = MemoLine & { kind: string; rate: number; section?: string; paid?: boolean; crn?: string }
export const memoFromCourses = (courses: Course[]): KindedLine[] =>
  courses.map((c) => ({ instructor: c.instructor, tutorId: c.tutor_id, intake: c.intake, course: `${c.subject} ${c.number}`, section: c.section,
    startDate: c.start_date, students: c.students.length, amount: amount(c) ?? 0, kind: c.kind, rate: Number(c.rate) }))
export const memoFromRun = (rows: RunCourse[]): KindedLine[] =>
  rows.map((r) => ({ instructor: r.instructor, tutorId: r.tutor_id, intake: r.intake, course: `${r.subject} ${r.number}`, section: r.section,
    startDate: r.start_date, students: r.students, amount: Number(r.amount), kind: r.kind, rate: Number(r.rate), paid: r.paid, crn: r.crn }))
// The payroll memo: one Excel workbook (Faculty, Vocational if any, Summary) in payroll's layout, with live formulas.
export async function downloadMemos(lines: KindedLine[], date: Date, name: string) {
  const { default: writeXlsxFile } = await import('write-excel-file/browser') // loaded only when someone downloads
  await writeXlsxFile(payrollSheets(lines, date) as never, { features: [printLayout] } as never).toFile(`${name}.xlsx`)
}
// Payment statements in the chosen format: a styled HTML page (one page per instructor, print or save as PDF), or a
// flat CSV table for Excel.
export type StatementFormat = 'html' | 'csv'
export const downloadInstructorMemos = (lines: KindedLine[], date: Date, name: string, title: string, format: StatementFormat = 'html', style: StatementStyle = {}) =>
  format === 'csv' ? download(statementCsv(lines), `${name}.csv`) : download(instructorMemosHtml(lines, date, title, style), `${name}.html`, 'text/html')
// Each finalized payment as a cheque per instructor: numbered 1, 2, 3… in date order among the payments that instructor
// was part of, with the date it was finalized and when it was marked paid. `only` keeps one payment.
export const chequeLines = (runs: Run[], summaries: Record<string, RunCourse[]>, trail: Trail[], day: (d: string) => string, only?: string) => {
  const sorted = [...runs].sort((a, b) => a.created_at.localeCompare(b.created_at))
  return sorted.flatMap((r) => {
    const rows = summaries[r.id] ?? []
    return memoFromRun(rows).map((l, i) => {
      const n = sorted.filter((x) => x.created_at <= r.created_at && (summaries[x.id] ?? []).some((c) => c.instructor === l.instructor)).length
      const paidAt = rows[i].paid ? trail.filter((t) => t.run_id === r.id && t.instructor === l.instructor && t.paid).at(-1)?.at : undefined
      return { ...l, run: r.id, payment: `Payment ${n}`, paymentDate: day(r.created_at), paymentAt: r.created_at,
        paidOn: rows[i].paid ? (paidAt ? day(paidAt) : 'yes') : null }
    })
  }).filter((l) => !only || l.run === only)
}
export const studentsCsv = (courses: Course[]) => Papa.unparse(courses.flatMap((c) => c.students.map((s) => ({
  Tutor: c.instructor, Course: code(c), CRN: c.crn, 'Student ID': s.student_id, Name: s.name,
}))))
