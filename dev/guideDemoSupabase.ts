// Used only by the explicit guide-demo Vite mode. No runtime Supabase SDK, credentials or network requests.
import type { AuthChangeEvent, Session } from '@supabase/supabase-js'

type Listener = (event: AuthChangeEvent, session: Session | null) => void
const listeners = new Set<Listener>()
const error = { message: 'This local preview cannot save changes or contact external services.' }
const empty = { data: [], error: null }
const log = (operation: string) => {
  const browser = window as Window & { __guideDemoCalls?: string[] }
  ;(browser.__guideDemoCalls ??= []).push(operation)
}
const sampleSession = (id: string): Session => ({
  access_token: 'local-preview-only', refresh_token: 'local-preview-only', token_type: 'bearer', expires_in: 3600,
  user: { id, app_metadata: {}, user_metadata: { display_name: 'Sample employee' }, aud: 'authenticated', created_at: '2026-01-01T00:00:00Z', email: 'sample@example.invalid' },
})
let session: Session | null = sampleSession('demo-employee')
function emit(event: AuthChangeEvent) { listeners.forEach((listener) => listener(event, session)) }

// Empty, read-only results let the real screens mount; unexpected writes fail closed rather than falling back to a server.
function query(rows: Record<string, unknown>[] = []) {
  const chain = {
    select: () => chain, order: () => chain, limit: () => chain,
    eq: (column: string, value: unknown) => { rows = rows.filter((row) => !(column in row) || row[column] === value); return chain },
    range: () => chain, in: () => chain, gt: () => chain, lt: () => chain,
    single: async () => ({ data: null, error: null }), maybeSingle: async () => ({ data: null, error: null }),
    insert: async () => ({ data: null, error }), update: async () => ({ data: null, error }), delete: async () => ({ data: null, error }),
    then: <TResult1 = { data: typeof rows; error: null }, TResult2 = never>(
      resolve?: ((value: { data: typeof rows; error: null }) => TResult1 | PromiseLike<TResult1>) | null,
      reject?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
    ) => Promise.resolve({ data: rows, error: null }).then(resolve, reject),
  }
  return chain
}

const readOnlyRpcs = new Set(['payment_terms', 'activity', 'term_class_lists', 'compare_class_lists', 'term_courses', 'payment_trail'])
const sampleView = new URLSearchParams(window.location.search).get('guide-data')
const prepared = sampleView === 'prepared' || sampleView === 'archived'
// `transition` = a term first paid outside the app: its memo is imported and the base list isn't set yet.
const transition = sampleView === 'transition'
// `paid-outside` = the same term after Set as base list, with the late student claimed in a new batch. `paid-outside-base` = before that batch.
const paidOutside = sampleView === 'paid-outside' || sampleView === 'paid-outside-base'
// `offerings` = step 1 of the uploads is done: the term's offerings exist but no class list does.
const offeringRows = prepared || transition || paidOutside || sampleView === 'offerings' ? [
  { term: '202630', crn: 'TRAIN-CRN-01', subject: 'DEMO', course: '100', section: 'D11' },
  { term: '202630', crn: 'TRAIN-CRN-02', subject: 'DEMO', course: '200', section: 'D11' },
] : []

// Every name and identifier below is fictional. Enough for each guide step to point at its real control.
const sampleReport = { id: 'TRAIN-REPORT', as_of: '2026-09-27T07:00:00Z', has_grades: false, enrolments: 3 }
const laterReport = { id: 'TRAIN-LATER', as_of: '2026-10-15T07:00:00Z', has_grades: true, enrolments: 3 }
const line = (instructor: string, crn: string, number: string, students: number) => ({
  instructor, paid: false, crn, subject: 'DEMO', number, section: 'D11', start_date: '2026-09-09', kind: 'faculty', rate: 89.99, students, amount: students * 89.99, tutor_id: 'TRAIN-TUTOR', intake: 'SJM',
})
const sampleCourse = (crn: string, number: string, instructor: string, enrolled: number) => ({
  crn, subject: 'DEMO', number, section: 'D11', title: `Sample course ${number}`, instructor, start_date: '2026-09-09', end_date: '2026-12-18', payable_from: '2026-09-27',
  kind: 'faculty', enrolled, uploads: 2, paid_enrolment: enrolled, paid_completion: 0, registrar_enrolled: enrolled,
})
const sampleData: Record<string, unknown> = {
  payment_terms: [{ term: '202630', archived: sampleView === 'archived', has_base: true, latest_as_of: laterReport.as_of }],
  term_class_lists: [laterReport, sampleReport],
  term_dashboard: {
    preview: [], completions: [], runs: [{ id: 'TRAIN-BASE', created_at: sampleReport.as_of, kind: 'base', report_id: sampleReport.id, report: sampleReport }],
    summaries: { 'TRAIN-BASE': [line('River Example', 'TRAIN-CRN-01', '100', 2), line('Jordan Sample', 'TRAIN-CRN-02', '200', 1)] },
    trail: [], baseline: '2026-09-27', paid_counts: {}, uploads: [laterReport, sampleReport], is_admin: false,
  },
  term_courses: [sampleCourse('TRAIN-CRN-01', '100', 'River Example', 2), sampleCourse('TRAIN-CRN-02', '200', 'Jordan Sample', 1)],
  compare_class_lists: [
    { crn: 'TRAIN-CRN-02', course: 'DEMO 200 D11', instructor: 'Jordan Sample', student_id: 'TRAIN-STUDENT-04', name: 'Morgan Fiction', change: 'added' },
    { crn: 'TRAIN-CRN-01', course: 'DEMO 100 D11', instructor: 'River Example', student_id: 'TRAIN-STUDENT-02', name: 'Sam Sample', change: 'dropped' },
  ],
  term_statistics: {
    since: sampleReport.as_of, from_base: true, uploads: 2,
    courses: [
      { crn: 'TRAIN-CRN-01', course: 'DEMO 100 D11', tutor: 'River Example', at_start: 2, now: 1, completed: 0, drops: 1, reregistered: 0, late: 0 },
      { crn: 'TRAIN-CRN-02', course: 'DEMO 200 D11', tutor: 'Jordan Sample', at_start: 1, now: 2, completed: 0, drops: 0, reregistered: 0, late: 1 },
    ],
    events: [
      { as_of: laterReport.as_of, crn: 'TRAIN-CRN-02', course: 'DEMO 200 D11', student_id: 'TRAIN-STUDENT-04', name: 'Morgan Fiction', change: 'added' },
      { as_of: laterReport.as_of, crn: 'TRAIN-CRN-01', course: 'DEMO 100 D11', student_id: 'TRAIN-STUDENT-02', name: 'Sam Sample', change: 'dropped' },
    ],
  },
  activity: [
    { id: 2, at: laterReport.as_of, action: 'class_list_imported', detail: { term: '202630', rows: 3 }, by_name: 'sample@example.invalid' },
    { id: 1, at: sampleReport.as_of, action: 'payment_finalized', detail: { term: '202630', kind: 'base' }, by_name: 'sample@example.invalid' },
  ],
}
const previewCourse = (crn: string, number: string, instructor: string, students: { student_id: string; name: string; code: string }[]) => ({
  report_id: laterReport.id, as_of: laterReport.as_of, term: '202630', crn, subject: 'DEMO', number, section: 'D11', title: `Sample course ${number}`,
  start_date: '2026-09-09', payable_from: '2026-09-27', payable: true, instructor, instructor_source: 'directory', tutor_id: 'TRAIN-TUTOR', intake: 'SJM',
  kind: 'faculty', rate: 89.99, enrolled: students.length, students,
})
const transitionData: Record<string, unknown> = {
  payment_terms: [{ term: '202630', archived: false, has_base: false, latest_as_of: laterReport.as_of }],
  term_dashboard: {
    // DEMO 100 has one more student than was paid. DEMO 200 matches, so its RE student stays one click away.
    preview: [
      previewCourse('TRAIN-CRN-01', '100', 'River Example', [
        { student_id: 'TRAIN-STUDENT-01', name: 'Alex Sample', code: 'IR' },
        { student_id: 'TRAIN-STUDENT-02', name: 'Sam Sample', code: 'IR' },
        { student_id: 'TRAIN-STUDENT-03', name: 'Casey Fiction', code: 'RE' },
      ]),
      previewCourse('TRAIN-CRN-02', '200', 'Jordan Sample', [{ student_id: 'TRAIN-STUDENT-04', name: 'Morgan Fiction', code: 'RE' }]),
    ],
    completions: [], runs: [], summaries: {}, trail: [], baseline: '2026-09-27',
    paid_counts: { 'TRAIN-CRN-01': 2, 'TRAIN-CRN-02': 1 }, uploads: [laterReport, sampleReport], is_admin: false,
  },
}
const baseRun = { id: 'TRAIN-BASE', created_at: sampleReport.as_of, kind: 'base', report_id: sampleReport.id, report: sampleReport }
const lateRun = { id: 'TRAIN-LATE', created_at: '2026-10-01T18:00:00Z', kind: 'new_learners', report_id: laterReport.id, report: laterReport }
const paidOutsideData: Record<string, unknown> = {
  payment_terms: [{ term: '202630', archived: false, has_base: true, latest_as_of: laterReport.as_of }],
  term_dashboard: {
    preview: [], completions: [], runs: sampleView === 'paid-outside' ? [baseRun, lateRun] : [baseRun],
    summaries: {
      'TRAIN-BASE': [line('River Example', 'TRAIN-CRN-01', '100', 2), line('Jordan Sample', 'TRAIN-CRN-02', '200', 1)],
      'TRAIN-LATE': [line('River Example', 'TRAIN-CRN-01', '100', 1)],
    },
    trail: [], baseline: '2026-09-27', paid_counts: { 'TRAIN-CRN-01': 2, 'TRAIN-CRN-02': 1 }, uploads: [laterReport, sampleReport], is_admin: false,
  },
}
function readRpc(name: string) {
  if (transition && name in transitionData) return { data: transitionData[name], error: null }
  if (paidOutside && name in paidOutsideData) return { data: paidOutsideData[name], error: null }
  if ((prepared || transition || paidOutside) && name in sampleData) return { data: sampleData[name], error: null }
  if (name === 'term_statistics') return { data: null, error: null }
  return readOnlyRpcs.has(name) ? empty : { data: null, error }
}
export const supabase = {
  auth: {
    getSession: async () => ({ data: { session }, error: null }),
    onAuthStateChange: (listener: Listener) => {
      listeners.add(listener)
      return { data: { subscription: { unsubscribe: () => { listeners.delete(listener) } } } }
    },
    signOut: async () => { session = null; emit('SIGNED_OUT'); return { error: null } },
    signInWithPassword: async ({ email }: { email: string; password: string }) => {
      session = sampleSession(`demo-${email.trim().toLowerCase()}`)
      emit('SIGNED_IN')
      return { data: { session }, error: null }
    },
    updateUser: async () => ({ data: { user: session?.user }, error }),
    resetPasswordForEmail: async () => ({ data: null, error }),
  },
  from: (table: string) => { log(`read:${table}`); return query(table === 'course_offerings' ? offeringRows : []) },
  rpc: async (name: string) => { log(`rpc:${name}`); return readRpc(name) },
  functions: { invoke: async (name: string) => { log(`blocked-function:${name}`); return { data: null, error } } },
}
export const lookupUsername = async () => 'sample@example.invalid'
