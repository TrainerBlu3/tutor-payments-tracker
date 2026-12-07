import { useEffect, useRef, useState } from 'react'
import { Button, Card, FileButton, Group, Stack, Text } from '@mantine/core'
import { IconArrowRight, IconCircleCheck } from '@tabler/icons-react'
import UploadReviewModal from '../components/UploadReviewModal.tsx'
import { notifications } from '@mantine/notifications'
import { supabase } from '../lib/supabase.ts'
import { useDates } from '../lib/prefs.tsx'
import { seasonName, termName } from '../lib/terms.tsx'
import { parseOfferings } from '../imports/parseOfferings.ts'
import { classListWarnings, parseClassList } from '../imports/parseClassList.ts'
import { fail, payable, sum, type Course, type Term, type Upload } from './shared.ts'
import { uploadStatus, type UploadStatus } from './uploadStatus.ts'

type Pending = { title: string; summary: string[]; warnings: string[]; send?: () => Promise<void> }

// `label` is for the one-line form, where the status has no heading above it.
function Status({ status, label }: { status: UploadStatus; label?: string }) {
  const next = status.state === 'next'
  return (
    <span style={{ display: 'flex', alignItems: 'center', gap: 4, marginTop: 2 }}>
      {status.state === 'done' && <IconCircleCheck size={14} color="var(--mantine-color-green-filled)" aria-hidden style={{ flexShrink: 0 }} />}
      {next && <IconArrowRight size={14} color="var(--mantine-color-orange-filled)" aria-hidden style={{ flexShrink: 0 }} />}
      <Text span size="xs" fw={next ? 600 : 400} c={status.state === 'waiting' ? 'dimmed' : 'var(--mantine-color-text)'}>
        {label && <Text span inherit c="dimmed">{label}: </Text>}{status.text}
      </Text>
    </span>
  )
}

// The two upload buttons, in the order they are used (course offerings, class list). Each file is read and checked in
// the browser, then a confirm box shows what it is plus any warnings before anything is saved. A class list whose term
// has no offerings is refused here: only the offerings say which rows are DE and who tutors them.
export default function Uploads({ term, terms, uploads, onUploaded }: {
  term: string | null; terms: Term[] | null; uploads: Upload[]; onUploaded: (term?: string) => Promise<unknown>
}) {
  const { when, day } = useDates()
  const [offerings, setOfferings] = useState<Record<string, number> | null>(null) // courses per term; null until loaded
  async function loadOfferings() {
    const { data, error } = await supabase.from('course_offerings').select('term')
    if (error) return fail('Could not load the course offerings', error)
    const counts: Record<string, number> = {}
    for (const row of data as { term: string }[]) counts[row.term] = (counts[row.term] ?? 0) + 1
    setOfferings(counts)
  }
  useEffect(() => { loadOfferings() }, [])
  const status = offerings && terms && uploadStatus({
    offerings, listTerms: terms.map((t) => t.term), selected: term, latestList: uploads[0]?.as_of ?? null, termName: seasonName, when: day,
  })
  const [busy, setBusy] = useState('')
  const [pending, setPending] = useState<Pending | null>(null) // an upload waiting for OK
  const resetOfferings = useRef<() => void>(null) // so the same file can be chosen again
  const resetList = useRef<() => void>(null)

  // Uploading reads and checks the file, then asks before saving: what it is (term, date, size) plus any warnings.
  async function upload(file: File | null, kind: 'class list' | 'offerings') {
    if (!file) return
    ;(kind === 'offerings' ? resetOfferings : resetList).current?.()
    setBusy(kind)
    try {
      const { readSheet } = await import('read-excel-file/browser') // loaded only when someone uploads
      const sheet = await readSheet(file)
      if (kind === 'class list') {
        const { asOf, hasGrades, rows } = parseClassList(sheet)
        // Reports often list every Banner section college-wide; drop rows whose course isn't in this term's DE
        // offerings before sending them over the wire, so a 19k-row file doesn't ship ~18k rows the server would
        // throw away anyway. Falls back to sending everything if offerings for the term haven't been uploaded yet.
        const fileTerms = [...new Set(rows.map((r) => r.term))].sort()
        const uploaded = fileTerms[0]
        const found = uploaded ? await supabase.from('course_offerings').select('crn, subject, course, section').eq('term', uploaded) : null
        if (found?.error) throw found.error // a failed lookup must not read as "no offerings"
        const offerings = found?.data ?? []
        if (uploaded && !offerings.length) {
          setPending({
            title: 'Upload Course offerings first',
            summary: [file.name, `${seasonName(uploaded)}: ${rows.length} row${rows.length === 1 ? '' : 's'}`],
            warnings: [`There are no Course offerings for ${seasonName(uploaded)} yet. They tell the app which courses are Distance Education and who tutors them. Upload them, then upload this class list again.`],
          })
          return
        }
        const validCrns = new Set(offerings.map((o) => o.crn))
        const sendRows = rows.filter((r) => validCrns.has(r.crn))
        const preSkipped = rows.length - sendRows.length
        const registered = sendRows.filter((r) => !r.registration_code || ['AU', 'IR', 'PR', 'RE'].includes(r.registration_code.toUpperCase()))
        const inFile = new Set(sendRows.map((r) => r.crn))
        const latest = uploaded ? (((await supabase.rpc('term_class_lists', { p_term: uploaded })).data ?? []) as Upload[])[0] : undefined
        setPending({
          title: 'Upload this class list?',
          summary: [
            file.name,
            `Data as of ${when(asOf)}${hasGrades ? ', with final grades' : ', no grades'}`,
            `${uploaded ? termName(uploaded) : 'No term'}: ${registered.length} registrations in ${inFile.size} DE courses`
              + (preSkipped ? ` (${preSkipped} other rows left out)` : ''),
          ],
          warnings: classListWarnings({
            asOf, terms: fileTerms, selectedTerm: term, registered: registered.length,
            missing: offerings.filter((o) => !inFile.has(o.crn)).map((o) => `${o.subject} ${String(o.course).split(' ')[0]} ${o.section}`),
            latest: latest ? { as_of: latest.as_of, enrolments: latest.enrolments, label: when(latest.as_of) } : null,
          }),
          send: async () => {
            const { data: reportId, error } = await supabase.rpc('import_class_list', { p_as_of: asOf, p_rows: sendRows, p_has_grades: hasGrades })
            if (error) throw error
            const stored = (await supabase.from('class_list_reports').select('skipped, not_registered').eq('id', reportId).single()).data
            const skipped = (stored?.skipped ?? 0) as number + preSkipped
            const notRegistered = (stored?.not_registered ?? 0) as number
            const fresh = uploaded ? payable(((await supabase.rpc('payment_preview', { p_term: uploaded })).data ?? []) as Course[]) : []
            const done = uploaded && hasGrades ? payable(((await supabase.rpc('completion_preview', { p_term: uploaded })).data ?? []) as Course[]) : []
            notifications.show({
              title: `Class list uploaded (data as of ${when(asOf)})`, autoClose: 10000,
              message: (skipped ? `${skipped} rows skipped (courses not in the Course offerings report). ` : '')
                + (notRegistered ? `${notRegistered} waitlisted or dropped left out. ` : '') + (fresh.length === 0 ? 'No new registrations to claim.'
                : `${sum(fresh, (c) => c.students.length)} registrations not claimed yet in ${fresh.length} courses, for ${new Set(fresh.map((c) => c.instructor)).size} tutors.`)
                + (!hasGrades ? ' This list has no grades, so completions were not checked.'
                  : done.length ? ` ${sum(done, (c) => c.students.length)} completions not claimed yet.` : ' No new completions.'),
            })
            await onUploaded(uploaded)
          },
        })
      } else {
        const rows = parseOfferings(sheet)
        const fileTerms = [...new Set(rows.map((r) => r.term))].sort()
        const starts = rows.map((r) => r.start_date).sort()
        setPending({
          title: 'Upload these course offerings?',
          summary: [file.name, `${fileTerms.map(termName).join(', ') || 'No term'}: ${rows.length} courses, starting ${starts[0] ?? '-'} to ${starts.at(-1) ?? '-'}`],
          warnings: [
            ...(fileTerms.length > 1 ? [`This file has ${fileTerms.length} terms; only one is expected.`] : []),
            ...(term && fileTerms.length && !fileTerms.includes(term) ? [`This file is for ${fileTerms.map(termName).join(', ')}, but the page is showing ${termName(term)}.`] : []),
          ],
          send: async () => {
            const { data, error } = await supabase.rpc('import_offerings', { p_rows: rows })
            if (error) throw error
            notifications.show({ title: 'Course offerings uploaded', message: `${data} courses: tutor names and dates updated.` })
            await Promise.all([onUploaded(), loadOfferings()])
          },
        })
      }
    } catch (e) {
      fail(`Could not read the ${kind}`, e as Error)
    } finally {
      setBusy('')
    }
  }

  async function sendPending() {
    if (!pending?.send) return
    setBusy('pending')
    try {
      await pending.send()
      setPending(null)
    } catch (e) {
      fail('Could not upload', e as Error)
    } finally {
      setBusy('')
    }
  }

  const button = (kind: 'class list' | 'offerings', guide: string, label: string, variant: string, size = 'sm') => (
    <FileButton resetRef={kind === 'offerings' ? resetOfferings : resetList} accept=".xlsx" onChange={(f) => upload(f, kind)}>
      {(props) => <Button {...props} data-guide={guide} size={size} variant={variant} loading={busy === kind}>{label}</Button>}
    </FileButton>
  )
  const step = (kind: 'class list' | 'offerings', guide: string, title: string, about: string, state?: UploadStatus) => (
    <Group justify="space-between" wrap="nowrap" gap="md">
      <div>
        <Text fw={600}>{title}</Text>
        <Text size="sm" c="dimmed">{about}</Text>
        {state && <Status status={state} />}
      </div>
      {button(kind, guide, 'Upload', state?.state === 'next' ? 'filled' : 'default')}
    </Group>
  )
  // Both reports in place: one quiet line. While either is missing: the two numbered steps, which is all a new term needs.
  const inPlace = !status || (status.offerings.state === 'done' && status.classList.state === 'done')
  return (
    <>
      {inPlace ? (
        <Group gap="lg" wrap="wrap">
          {status && <Status status={status.offerings} label="Course offerings" />}
          {status && <Status status={status.classList} label="Class list" />}
          <Group gap="xs" ml="auto">
            {button('offerings', 'upload-offerings', 'Upload offerings', 'subtle', 'xs')}
            {button('class list', 'upload-class-list', 'Upload class list', 'default', 'xs')}
          </Group>
        </Group>
      ) : (
        <Card withBorder maw={560}>
          <Stack gap="md">
            {step('offerings', 'upload-offerings', '1. Course offerings', 'Once per term: tutors and dates', status.offerings)}
            {step('class list', 'upload-class-list', '2. Class list', 'Banner Multi-Class List .xlsx', status.classList)}
          </Stack>
        </Card>
      )}
    <UploadReviewModal opened={!!pending} onClose={() => setPending(null)} title={pending?.title ?? ''}
      summary={pending?.summary ?? []} warnings={pending?.warnings ?? []} busy={busy === 'pending'}
      onConfirm={pending?.send ? sendPending : undefined} />
    </>
  )
}
