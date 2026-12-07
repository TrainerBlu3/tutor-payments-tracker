import { useEffect, useState } from 'react'
import { notifications } from '@mantine/notifications'
import { supabase } from '../lib/supabase.ts'
import { useDates, usePrefs } from '../lib/prefs.tsx'
import { seasonName } from '../lib/terms.tsx'
import { BRAND, type BrandColor } from '../lib/brand.ts'
import { emailFor } from '../imports/parseTutorEmails.ts'
import { emailDraft, outlookWebLink, statementEmailHtml, statementEmailText } from './payrollMemo.ts'
import {
  UNKNOWN, chequeLines, download, downloadInstructorMemos, fail, payable, sum,
  type Course, type Run, type RunCourse, type Student, type Term, type Trail, type Upload,
} from './shared.ts'

export type Confirm = 'base' | 'new' | 'done' | 'undo' | 'undoLast' | 'archive' | 'purge' | null

// Everything the Payments tab knows and does for the chosen term: loaded in one call (term_dashboard), plus the actions
// the sub-tabs and pop-ups share. The sub-tab components just render from this.
export function usePayments() {
  const { day } = useDates()
  const { statementFormat: format, statementShow: show, statementColour, feeColours, emailVia, statementTerm, statementStudents } = usePrefs().prefs
  const style = { accent: BRAND[statementColour as BrandColor] ?? BRAND.cherry, feeColours, term: statementTerm }
  const [terms, setTerms] = useState<Term[] | null>(null)
  const [term, setTerm] = useState<string | null>(null)
  const [courses, setCourses] = useState<Course[]>([])
  const [completions, setCompletions] = useState<Course[]>([])
  const [runs, setRuns] = useState<Run[]>([])
  const [summaries, setSummaries] = useState<Record<string, RunCourse[]>>({})
  const [trail, setTrail] = useState<Trail[]>([])
  const [isAdmin, setIsAdmin] = useState(false) // only app admins see Purge
  const [baseline, setBaseline] = useState<string | null>(null) // the term's stable-list date, if set
  const [paidCounts, setPaidCounts] = useState<Record<string, number>>({}) // crn -> count already paid outside the app
  const [late, setLate] = useState<Record<string, string[]>>({}) // crn -> learners set aside as late registrations
  const [baselineDraft, setBaselineDraft] = useState<string | null>(null)
  const [tab, setTab] = useState<string | null>('base')
  const [busy, setBusy] = useState('')
  const [confirm, setConfirm] = useState<Confirm>(null)
  const [uploads, setUploads] = useState<Upload[]>([])
  const [periodStart, setPeriodStart] = useState<string | null>(null) // set by the office; otherwise the base list day
  const [emails, setEmails] = useState<{ name_key: string; email: string }[]>([]) // tutor addresses (Courses → Tutor emails)
  // Registrations that weren't in the previous class list (crn|student_id), to highlight in the preview, and that list's date.
  const [fresh, setFresh] = useState<{ keys: Set<string>; since: string } | null>(null)
  const [mailQueue, setMailQueue] = useState<{ name: string; link: string }[]>([]) // Outlook web messages to open one by one

  async function loadTerms(pick?: string) {
    const { data, error } = await supabase.rpc('payment_terms')
    if (error) return fail('Could not load terms', error)
    setTerms(data)
    const next = pick ?? term ?? (data as Term[]).find((t) => !t.archived)?.term ?? data[0]?.term ?? null
    setTerm(next)
    if (next) await loadTerm(next)
  }

  // One call returns everything the tab shows for the term (term_dashboard in the database).
  async function loadTerm(t: string) {
    const { data, error } = await supabase.rpc('term_dashboard', { p_term: t })
    if (error) return fail('Could not load payments', error)
    const d = data as {
      preview: Course[]; completions: Course[]; runs: Run[]; summaries: Record<string, RunCourse[]>; trail: Trail[]
      baseline: string | null; paid_counts: Record<string, number>; uploads: Upload[]; is_admin: boolean
    }
    setCourses(d.preview)
    setCompletions(d.completions)
    setUploads(d.uploads)
    setPaidCounts(d.paid_counts)
    // Where the class list has more learners than were already paid, the extra ones registered late: set that many aside.
    // Only staff can register after late registration, so late registrations are RE learners: pick those first.
    const reFirst = (xs: Student[]) => [...xs.filter((x) => x.code === 'RE'), ...xs.filter((x) => x.code !== 'RE')]
    setLate(Object.fromEntries(d.preview.filter((c) => d.paid_counts[c.crn] !== undefined && c.students.length > d.paid_counts[c.crn])
      .map((c) => [c.crn, reFirst(c.students).slice(0, c.students.length - d.paid_counts[c.crn]).map((x) => x.student_id)])))
    setBaseline(d.baseline)
    setBaselineDraft(d.baseline)
    setRuns(d.runs)
    setSummaries(d.summaries)
    setTrail(d.trail)
    setIsAdmin(d.is_admin)
    const { data: start } = await supabase.from('pay_period_starts').select('start_date').eq('term', t).maybeSingle()
    setPeriodStart(start?.start_date ?? null)
    // Compare the newest class list with the one before it (the same comparison as the Compare tab).
    const [latest, previous] = d.uploads
    setFresh(null)
    if (latest && previous) {
      const { data: changes } = await supabase.rpc('compare_class_lists', { p_a: previous.id, p_b: latest.id, p_term: t })
      setFresh({ since: previous.as_of, keys: new Set(((changes ?? []) as { crn: string; student_id: string; change: string }[])
        .filter((c) => c.change === 'added').map((c) => `${c.crn}|${c.student_id}`)) })
    }
  }

  async function loadTrail(t: string) {
    const { data, error } = await supabase.rpc('payment_trail', { p_term: t })
    if (error) return fail('Could not load the payment trail', error)
    setTrail(data)
  }
  useEffect(() => {
    loadTerms()
    supabase.from('instructor_emails').select('name_key, email').then(({ data }) => setEmails(data ?? []))
  }, [])

  // Runs one database action with a spinner on its button, then reloads the term.
  async function act(name: string, call: () => PromiseLike<{ error: { message: string } | null }>, done: string, then?: string) {
    setBusy(name)
    const { error } = await call()
    setBusy('')
    setConfirm(null)
    if (error) return fail('Something went wrong', error)
    notifications.show({ color: 'green', title: done, message: '' })
    if (then) setTab(then)
    await loadTerms(term!)
  }

  async function setKind(c: Course, kind: string | null) {
    if (!kind) return
    const { error } = await supabase.rpc('set_course_kind', { p_subject: c.subject, p_number: c.number, p_kind: kind })
    if (error) return fail('Could not change the rate type', error)
    await loadTerm(term!)
  }

  async function setPaid(run: string, instructor: string, paid: boolean) {
    const { error } = await supabase.rpc('set_instructor_paid', { p_run: run, p_instructor: instructor, p_paid: paid })
    if (error) return fail('Could not update', error)
    setSummaries({ ...summaries, [run]: summaries[run].map((c) => (c.instructor === instructor ? { ...c, paid } : c)) })
    await loadTrail(term!) // the paid switch is already updated on screen; refresh just the trail
  }

  async function exportRunStudents(run: Run) {
    const { data, error } = await supabase.rpc('export_pay_run', { p_run: run.id })
    if (error) return fail('Export failed', error)
    download(data, `payment-students-${run.created_at.slice(0, 10)}.csv`)
  }

  // Payment statements (styled HTML, printable): one payment, or the whole term when `run` is omitted; optionally one instructor.
  // `show` (top of the tab) keeps all payments, only paid ones, or only unpaid ones.
  function statementLines(run?: string, instructor?: string) {
    const lines = chequeLines(runs, summaries, trail, day, run).filter((l) => (!instructor || l.instructor === instructor)
      && (show === 'all' || (show === 'paid') === !!l.paidOn))
    if (lines.length === 0) notifications.show({ title: `No ${show === 'paid' ? 'submitted' : show === 'unpaid' ? 'not-submitted' : ''} payments to include`, message: 'Change All / Submitted / Not submitted at the top of the tab.' })
    return lines
  }
  // The students each line was paid for, from the payment records (paged: a base list can pass the API's 1,000-row
  // limit). Only when "list students" is on in Settings.
  async function withLearners<L extends { run: string; instructor: string; crn?: string }>(lines: L[]) {
    if (!statementStudents || lines.length === 0) return lines
    const runIds = [...new Set(lines.map((l) => l.run))], tutors = [...new Set(lines.map((l) => l.instructor))]
    const found: { run_id: string; instructor: string; crn: string; student_id: string; name: string }[] = []
    for (let from = 0; ; from += 1000) {
      let q = supabase.from('pay_run_lines').select('run_id, instructor, crn, student_id, name').in('run_id', runIds)
      if (tutors.length === 1) q = q.eq('instructor', tutors[0])
      const { data, error } = await q.order('name').range(from, from + 999)
      if (error) { fail('Could not load the students paid for', error); return lines }
      found.push(...data)
      if (data.length < 1000) break
    }
    const byLine = new Map<string, string[]>()
    for (const f of found) {
      const k = `${f.run_id}|${f.instructor}|${f.crn}`
      byLine.set(k, [...(byLine.get(k) ?? []), `${f.name} (${f.student_id})`])
    }
    return lines.map((l) => ({ ...l, learners: byLine.get(`${l.run}|${l.instructor}|${l.crn}`) ?? [] }))
  }
  async function statements(run?: string, instructor?: string) {
    const lines = await withLearners(statementLines(run, instructor))
    if (lines.length === 0) return
    const name = ['payment-statement', term, run ? lines[0]?.paymentAt.slice(0, 10) : 'term', instructor?.replace(/[^\w]+/g, '-'), show === 'all' ? '' : show === 'paid' ? 'submitted' : 'not-submitted'].filter(Boolean).join('-')
    downloadInstructorMemos(lines, new Date(), name, seasonName(term!), format, style)
  }

  // The same statements as Outlook drafts, one per instructor, addressed from the tutor email list. Nothing is sent:
  // each opens as a new message to check and send. Instructors without an address are listed instead.
  async function emailStatements(run?: string, instructor?: string) {
    // Outlook on the web opens in a new tab, which a browser only allows straight after the click: open it now, fill
    // it in once the students have loaded.
    const tab = emailVia === 'web' && instructor ? window.open('', '_blank') : null
    const lines = await withLearners(statementLines(run, instructor))
    const names = [...new Set(lines.map((l) => l.instructor))]
    const missing = names.filter((n) => !emailFor(n, emails))
    const subject = `Payment statement: ${seasonName(term!)}`
    const ready = names.filter((n) => emailFor(n, emails))
    if (emailVia === 'web') {
      // Browsers allow one new tab per click, so a single message opens now and several go into a list to click through.
      // A prefilled Outlook link has a length limit: past it, leave the student names out and point to the statement.
      const linkFor = (n: string) => {
        const mine = lines.filter((l) => l.instructor === n)
        const full = outlookWebLink(emailFor(n, emails)!, subject, statementEmailText(mine, seasonName(term!)))
        return full.length <= 7000 ? full : outlookWebLink(emailFor(n, emails)!, subject,
          statementEmailText(mine.map((l) => ({ ...l, learners: undefined })), seasonName(term!)) + '\n\n(The list of students is on your printed payment statement.)')
      }
      const links = ready.map((n) => ({ name: n, link: linkFor(n) }))
      if (tab) { if (links.length) { tab.opener = null; tab.location.href = links[0].link } else tab.close() }
      else if (links.length === 1) window.open(links[0].link, '_blank', 'noopener')
      else if (links.length > 1) setMailQueue(links)
    } else {
      ready.forEach((n, i) => setTimeout(() => download(
        emailDraft(emailFor(n, emails)!, subject, statementEmailHtml(lines.filter((l) => l.instructor === n), seasonName(term!), style)),
        `email-${n.replace(/[^\w]+/g, '-')}.eml`, 'message/rfc822'), i * 400))
    }
    if (missing.length) notifications.show({ color: 'orange', autoClose: false, title: `No email address for ${missing.length} tutor${missing.length === 1 ? '' : 's'}`,
      message: `${missing.join('; ')}. Add them on the Courses tab (Tutor emails).` })
  }

  const base = runs.find((r) => r.kind === 'base')
  const due = payable(courses)
  const lastRun = runs.at(-1)
  // The base list without the learners set aside as late registrations.
  const shownBase = (cs: Course[]) => base ? cs : cs.map((c) => ({ ...c, students: c.students.filter((x) => !(late[c.crn] ?? []).includes(x.student_id)) }))
  return {
    terms, term, setTerm, courses, completions, runs, summaries, trail, isAdmin, baseline, paidCounts, late, setLate,
    baselineDraft, setBaselineDraft, tab, setTab, busy, confirm, setConfirm, uploads,
    loadTerms, loadTerm, act, setKind, setPaid, exportRunStudents, statements, emailStatements, fresh, periodStart, mailQueue, setMailQueue, emailVia, shownBase, format, show, style,
    archived: !!terms?.find((t) => t.term === term)?.archived,
    base, due, lastRun,
    later: runs.filter((r) => r.kind === 'new_learners'),
    completionRuns: runs.filter((r) => r.kind === 'completion'),
    dueDone: payable(completions),
    baseDue: shownBase(due),
    lateCount: sum(Object.values(late), (ids) => ids.length),
    missingRate: due.some((c) => c.rate === null),
    blockedByUnknown: due.some((c) => c.instructor === UNKNOWN), // never finalize money to "Unknown instructor"
    lastRunUndoable: !!lastRun && !(summaries[lastRun.id] ?? []).some((c) => c.paid),
  }
}
export type PaymentsState = ReturnType<typeof usePayments>
