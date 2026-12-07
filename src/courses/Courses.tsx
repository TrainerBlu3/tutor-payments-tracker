import { useEffect, useState } from 'react'
import Papa from 'papaparse'
import { Accordion, Badge, Button, Drawer, Group, Modal, Select, Stack, Table, Text, TextInput, Textarea, Title } from '@mantine/core'
import { PageHeader } from '../lib/ui.tsx'
import { notifications } from '@mantine/notifications'
import { supabase } from '../lib/supabase.ts'
import { useDates } from '../lib/prefs.tsx'
import { TermSelect } from '../lib/terms.tsx'
import BrightspaceCourses from './BrightspaceCourses.tsx'
import TutorEmails from './TutorEmails.tsx'
import { parsePayrollMemo } from '../imports/parsePayrollMemo.ts'

// Every course in the term's Banner uploads (no adding by hand), with a page per course. Brightspace stays below, optional.
// The instructor directory (payroll name, tutor ID, intake) is loaded from a pasted payroll memo or edited per course.
type Course = {
  crn: string; subject: string; number: string; section: string; title: string | null; instructor: string
  start_date: string; end_date: string | null; payable_from: string; kind: 'faculty' | 'vocational'
  enrolled: number; uploads: number; paid_enrolment: number; paid_completion: number; registrar_enrolled: number | null
}
type Directory = { crn: string; instructor: string; tutor_id: string | null; intake: string | null; paid_count: number | null }
type History = { report_id: string; as_of: string; has_grades: boolean; enrolled: number; added: number; dropped: number; completed: number }
type Learner = {
  student_id: string; name: string; email: string | null; in_latest: boolean; first_seen: string; completed: boolean
  enrolment_paid_at: string | null; enrolment_kind: 'base' | 'new_learners' | null; completion_paid_at: string | null
}

const fail = (title: string, e: { message: string }) => notifications.show({ color: 'red', title, message: e.message, autoClose: false })
const code = (c: { subject: string; number: string; section: string }) => `${c.subject} ${c.number} ${c.section}`

export default function Courses() {
  const { day } = useDates()
  const date = (d: string) => day(d + 'T00:00')
  const [term, setTerm] = useState<string | null>(null)
  const [courses, setCourses] = useState<Course[] | null>(null)
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState<Course | null>(null)
  const [directory, setDirectory] = useState<Record<string, Directory>>({})
  const [importing, setImporting] = useState(false)
  const [memoText, setMemoText] = useState('')

  async function load(t: string) {
    const [list, dir] = await Promise.all([
      supabase.rpc('term_courses', { p_term: t }),
      supabase.from('course_instructors').select('crn, instructor, tutor_id, intake, paid_count').eq('term', t),
    ])
    const error = list.error ?? dir.error
    if (error) return fail('Could not load courses', error)
    setCourses(list.data)
    setDirectory(Object.fromEntries((dir.data as Directory[]).map((d) => [d.crn, d])))
  }

  async function importMemo() {
    const rows = parsePayrollMemo(memoText)
    if (rows.length === 0) return fail('Nothing to import', { message: 'Paste the memo rows: TUTOR NAME, ID, COURSE, INTAKE, count (tab-separated, as copied from Word or Excel).' })
    const { data, error } = await supabase.rpc('import_payroll_memo', { p_term: term, p_rows: rows })
    if (error) return fail('Could not import the memo', error)
    notifications.show({
      color: data.unmatched.length ? 'orange' : 'green', autoClose: data.unmatched.length ? false : 6000,
      title: `${data.saved} courses saved to the directory`,
      message: data.unmatched.length ? `Not matched: ${data.unmatched.join(', ')}` : 'Every line matched a course this term.',
    })
    setImporting(false)
    setMemoText('')
    await load(term!)
  }
  useEffect(() => { if (term) load(term) }, [term])

  async function setKind(c: Course, kind: string | null) {
    if (!kind) return
    const { error } = await supabase.rpc('set_course_kind', { p_subject: c.subject, p_number: c.number, p_kind: kind })
    if (error) return fail('Could not change the rate type', error)
    await load(term!)
  }

  const q = query.trim().toLowerCase()
  const shown = (courses ?? []).filter((c) => !q || [code(c), c.title, c.instructor, c.crn].some((v) => v?.toLowerCase().includes(q)))

  return (
    <Stack mt="xl">
      <PageHeader title="Courses" help="Every course in this term's class lists. Click one for its history and registrations.">
          {term && <Button data-guide="courses-import" variant="default" onClick={() => setImporting(true)}>Import Payroll memo…</Button>}
          {term && <div data-guide="courses-emails"><TutorEmails instructors={[...new Set((courses ?? []).map((c) => c.instructor))]} /></div>}
          {term && <TextInput wrapperProps={{ 'data-guide': 'courses-search' }} w={260} aria-label="Search" placeholder="Search course, title, CRN or tutor" value={query} onChange={(e) => setQuery(e.currentTarget.value)} />}
          <TermSelect value={term} onChange={setTerm} />
      </PageHeader>

      {(!term || courses?.length === 0) && <Text c="dimmed">No class lists yet. Upload one on the Payments tab.</Text>}
      {shown.length > 0 && (
        <div data-guide="courses-table"><Table.ScrollContainer minWidth={900} maxHeight="70vh">
          <Table striped highlightOnHover stickyHeader>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Course</Table.Th><Table.Th>CRN</Table.Th><Table.Th>Tutor</Table.Th><Table.Th>Intake</Table.Th>
                <Table.Th ta="right">Enrolled</Table.Th><Table.Th>Payable from</Table.Th>
                <Table.Th ta="right">Claimed</Table.Th><Table.Th ta="right">Completions claimed</Table.Th><Table.Th>Rate type</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {shown.map((c) => (
                <Table.Tr key={c.crn} style={{ cursor: 'pointer' }} onClick={() => setOpen(c)}>
                  <Table.Td><Text size="sm" fw={600}>{code(c)}</Text><Text size="xs" c="dimmed">{c.title}</Text></Table.Td>
                  <Table.Td>{c.crn}</Table.Td>
                  <Table.Td>
                    <Text size="sm">{c.instructor}</Text>
                    {directory[c.crn]?.tutor_id ? <Text size="xs" c="dimmed">ID {directory[c.crn].tutor_id}</Text>
                      : <Text size="xs" c="var(--app-warning)">no tutor ID</Text>}
                  </Table.Td>
                  <Table.Td>{directory[c.crn]?.intake ?? '-'}</Table.Td>
                  <Table.Td ta="right">
                    {c.enrolled}
                    {c.registrar_enrolled !== null && c.registrar_enrolled !== c.enrolled && (
                      <Text size="xs" c="var(--app-warning)" title="Enrolled count in the Course offerings report">registrar {c.registrar_enrolled}</Text>
                    )}
                  </Table.Td>
                  <Table.Td>{date(c.payable_from)}</Table.Td>
                  <Table.Td ta="right">{c.paid_enrolment}</Table.Td>
                  <Table.Td ta="right">{c.paid_completion}</Table.Td>
                  <Table.Td onClick={(e) => e.stopPropagation()}>
                    <Select size="xs" w={130} value={c.kind} onChange={(k) => setKind(c, k)} allowDeselect={false} aria-label={`Rate type for ${code(c)}`}
                      data={[{ value: 'faculty', label: 'Faculty' }, { value: 'vocational', label: 'Vocational' }]} />
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </Table.ScrollContainer></div>
      )}
      {courses && courses.length > 0 && shown.length === 0 && <Text c="dimmed">No courses match.</Text>}

      {term && (
        <Accordion data-guide="courses-brightspace" variant="contained" mt="lg">
          <Accordion.Item value="brightspace">
            <Accordion.Control>
              <Text fw={600}>Brightspace (optional, not used for pay)</Text>
            </Accordion.Control>
            <Accordion.Panel><BrightspaceCourses /></Accordion.Panel>
          </Accordion.Item>
        </Accordion>
      )}

      {term && <CourseDrawer term={term} course={open} entry={open ? directory[open.crn] : undefined} onClose={() => setOpen(null)} onSaved={() => load(term)} />}

      <Modal opened={importing} onClose={() => setImporting(false)} title="Import a Payroll memo" size="lg">
        <Stack>
          <Text size="sm">
            Copy the memo's rows from Word or Excel (TUTOR NAME, ID, COURSE, INTAKE and the count) and paste them below. Each course gets
            that tutor's Payroll name, ID and intake for this term. The count is kept as what's already been claimed, which sets aside late
            registrations when you set the base list.
          </Text>
          <Textarea autosize minRows={8} maxRows={16} value={memoText} onChange={(e) => setMemoText(e.currentTarget.value)}
            placeholder={'ASPEN, DAVID\t300900011\tECON 115\tSJM\t31'} />
          <Text size="sm" c="dimmed">{parsePayrollMemo(memoText).length} course lines found</Text>
          <Group justify="end">
            <Button variant="default" onClick={() => setImporting(false)}>Cancel</Button>
            <Button onClick={importMemo} disabled={!memoText.trim()}>Import</Button>
          </Group>
        </Stack>
      </Modal>
    </Stack>
  )
}

function CourseDrawer({ term, course, entry, onClose, onSaved }: {
  term: string; course: Course | null; entry: Directory | undefined; onClose: () => void; onSaved: () => void
}) {
  const { when, day } = useDates()
  const [history, setHistory] = useState<History[]>([])
  const [learners, setLearners] = useState<Learner[]>([])
  const [draft, setDraft] = useState({ instructor: '', tutor_id: '', intake: '' })

  useEffect(() => {
    setDraft({ instructor: entry?.instructor ?? course?.instructor ?? '', tutor_id: entry?.tutor_id ?? '', intake: entry?.intake ?? '' })
  }, [course, entry])

  async function saveInstructor() {
    const { error } = await supabase.rpc('set_course_instructor', { p_term: term, p_crn: course!.crn, p_instructor: draft.instructor, p_tutor_id: draft.tutor_id, p_intake: draft.intake })
    if (error) return fail('Could not save the tutor', error)
    notifications.show({ color: 'green', title: 'Tutor saved', message: `${code(course!)} for ${term}` })
    onSaved()
  }

  useEffect(() => {
    if (!course) return
    Promise.all([
      supabase.rpc('course_history', { p_term: term, p_crn: course.crn }),
      supabase.rpc('course_learners', { p_term: term, p_crn: course.crn }),
    ]).then(([h, l]) => {
      const error = h.error ?? l.error
      if (error) return fail('Could not load the course', error)
      setHistory(h.data)
      setLearners(l.data)
    })
  }, [course, term])

  function exportCsv() {
    const csv = Papa.unparse(learners.map((l) => ({
      'Student ID': l.student_id, Name: l.name, Email: l.email ?? '', 'In latest list': l.in_latest ? 'yes' : 'no (dropped)',
      Claimed: l.enrolment_paid_at ? `${l.enrolment_kind === 'base' ? 'base list' : 'new registrations'} ${l.enrolment_paid_at.slice(0, 10)}` : 'not yet',
      Completion: l.completion_paid_at ? `claimed ${l.completion_paid_at.slice(0, 10)}` : l.completed ? 'completed, not claimed yet' : '',
    })))
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }))
    link.download = `class-list-${course!.subject}${course!.number}-${course!.section}-${term}.csv`
    link.click()
    URL.revokeObjectURL(link.href)
  }

  return (
    <Drawer opened={!!course} onClose={onClose} position="right" size="xl"
      title={course && <div><Title order={4}>{code(course)} · {course.title}</Title><Text size="sm" c="dimmed">{course.instructor} · CRN {course.crn}</Text></div>}>
      {course && (
        <Stack>
          <Group gap="xs">
            <Badge variant="light">{course.enrolled} enrolled</Badge>
            <Badge variant="light" color="gray">starts {day(course.start_date + 'T00:00')}</Badge>
            <Badge variant="light" color="gray">payable from {day(course.payable_from + 'T00:00')}</Badge>
            <Badge variant="light" color="green">{course.paid_enrolment} claimed</Badge>
            <Badge variant="light" color="green">{course.paid_completion} completions paid</Badge>
          </Group>

          <Title order={5}>Tutor (for Payroll)</Title>
          <Group align="end">
            <TextInput label="Payroll name" placeholder="LAST, FIRST" w={220} value={draft.instructor} onChange={(e) => setDraft({ ...draft, instructor: e.currentTarget.value })} />
            <TextInput label="Tutor ID" w={130} value={draft.tutor_id} onChange={(e) => setDraft({ ...draft, tutor_id: e.currentTarget.value })} />
            <TextInput label="Intake" description="S / SJ / SM / SJM" w={110} value={draft.intake} onChange={(e) => setDraft({ ...draft, intake: e.currentTarget.value.toUpperCase() })} />
            <Button variant="default" onClick={saveInstructor}>Save</Button>
          </Group>
          <Text size="xs" c="dimmed">
            {entry ? 'From the tutor directory.' : 'Not in the directory yet; shown from the Course offerings report.'}
            {entry?.paid_count != null && ` Already paid outside the app: ${entry.paid_count} registrations.`}
            {' '}Intake: the intakes the course runs in (S = September, J = January, M = May). Leave the name empty and save to remove the entry.
          </Text>

          <Title order={5}>Enrolment over time</Title>
          <Table verticalSpacing={4}>
            <Table.Thead>
              <Table.Tr><Table.Th>Class list</Table.Th><Table.Th ta="right">Enrolled</Table.Th><Table.Th ta="right">Joined</Table.Th><Table.Th ta="right">Left</Table.Th><Table.Th ta="right">Completed</Table.Th></Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {history.map((h) => (
                <Table.Tr key={h.report_id}>
                  <Table.Td>{when(h.as_of)} {h.has_grades && <Badge size="xs" variant="light" color="gray">grades</Badge>}</Table.Td>
                  <Table.Td ta="right">{h.enrolled}</Table.Td>
                  <Table.Td ta="right" c={h.added ? 'green' : 'dimmed'}>{h.added ? `+${h.added}` : '-'}</Table.Td>
                  <Table.Td ta="right" c={h.dropped ? 'var(--app-warning)' : 'dimmed'}>{h.dropped ? `−${h.dropped}` : '-'}</Table.Td>
                  <Table.Td ta="right">{h.has_grades ? h.completed : '-'}</Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>

          <Group justify="space-between">
            <Title order={5}>Registrations ({learners.length})</Title>
            <Button size="xs" variant="default" onClick={exportCsv} disabled={learners.length === 0}>Export CSV</Button>
          </Group>
          <Table verticalSpacing={4} striped>
            <Table.Thead>
              <Table.Tr><Table.Th>Registration</Table.Th><Table.Th>Student ID</Table.Th><Table.Th>Enrolment</Table.Th><Table.Th>Completion</Table.Th></Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {learners.map((l) => (
                <Table.Tr key={l.student_id} opacity={l.in_latest ? 1 : 0.6}>
                  <Table.Td>{l.name}{!l.in_latest && <Badge size="xs" ml={6} color="gray" variant="light">dropped</Badge>}</Table.Td>
                  <Table.Td>{l.student_id}</Table.Td>
                  <Table.Td>
                    {l.enrolment_paid_at
                      ? <Badge size="sm" color="green" variant="light">{l.enrolment_kind === 'base' ? 'Base list' : 'New registration'} · {day(l.enrolment_paid_at)}</Badge>
                      : <Text size="sm" c="dimmed">Not claimed yet</Text>}
                  </Table.Td>
                  <Table.Td>
                    {l.completion_paid_at ? <Badge size="sm" color="green" variant="light">Claimed · {day(l.completion_paid_at)}</Badge>
                      : l.completed ? <Badge size="sm" variant="light">Completed, not claimed yet</Badge> : <Text size="sm" c="dimmed">-</Text>}
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </Stack>
      )}
    </Drawer>
  )
}
