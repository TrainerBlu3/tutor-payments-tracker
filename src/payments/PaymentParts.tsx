import { useState, type ReactNode } from 'react'
import { Button, Card, Group, Menu, Modal, Stack, Table, Text } from '@mantine/core'
import { IconCheck, IconChevronDown, IconDownload, IconExternalLink, IconFileSpreadsheet, IconFileText, IconMail } from '@tabler/icons-react'
import { useDates } from '../lib/prefs.tsx'
import { seasonName } from '../lib/terms.tsx'
import { UNKNOWN, code, download, downloadInstructorMemos, downloadMemos, memoFromCourses, memoFromRun, money, studentsCsv, sum, type Course, type Run } from './shared.ts'
import RunTable from './RunTable.tsx'
import type { PaymentsState } from './usePayments.ts'

// Pieces shared by the sub-tabs.

// The quiet row under a finalized batch: Email, a Downloads menu, and whatever the batch adds (its Undo).
export function BatchActions({ p, run, children }: { p: PaymentsState; run: Run; children?: ReactNode }) {
  const rows = p.summaries[run.id] ?? []
  const name = run.kind === 'base' ? `batch-detail-${p.term}-base` : `batch-detail-${p.term}-${run.kind}-${run.created_at.slice(0, 10)}`
  return (
    <Group gap="xs">
      <Button size="xs" variant="default" leftSection={<IconMail size={14} />} onClick={() => p.emailStatements(run.id)}>Email statements</Button>
      <Menu position="bottom-start" shadow="md">
        <Menu.Target>
          <Button size="xs" variant="default" leftSection={<IconDownload size={14} />} rightSection={<IconChevronDown size={14} />}>Downloads</Button>
        </Menu.Target>
        <Menu.Dropdown>
          <Menu.Item leftSection={<IconFileText size={14} />} onClick={() => p.statements(run.id)}>Payment statements</Menu.Item>
          <Menu.Item leftSection={<IconDownload size={14} />} onClick={() => p.exportRunStudents(run)}>Registration list</Menu.Item>
          <Menu.Item leftSection={<IconFileSpreadsheet size={14} />} onClick={() => downloadMemos(memoFromRun(rows), new Date(run.created_at), name)}>Batch detail (Excel), not for Payroll</Menu.Item>
        </Menu.Dropdown>
      </Menu>
      {children}
    </Group>
  )
}

// A finalized payment: date, total, the instructor table with paid switches, downloads, and Undo if it's the latest one.
export function PaymentCard({ p, run, source }: { p: PaymentsState; run: Run; source: 'class list' | 'grades' }) {
  const { when } = useDates()
  const rows = p.summaries[run.id] ?? []
  return (
    <Card withBorder>
      <Stack gap="xs">
        <Group justify="space-between">
          <Text fw={600}>{when(run.created_at)} <Text span size="sm" c="dimmed">· {source} as of {when(run.report.as_of)}</Text></Text>
          <Text fw={700}>{money(sum(rows, (r) => Number(r.amount)))}</Text>
        </Group>
        <RunTable run={run.id} rows={rows} onPaid={(i, paid) => p.setPaid(run.id, i, paid)} onStatement={(i) => p.statements(run.id, i)} onEmail={(i) => p.emailStatements(run.id, i)} />
        <BatchActions p={p} run={run}>
          {run.id === p.lastRun?.id && (
            <Button ml="auto" size="xs" variant="subtle" color="red" disabled={!p.lastRunUndoable}
              title={p.lastRunUndoable ? undefined : 'Mark everyone in it not submitted first'} onClick={() => p.setConfirm('undoLast')}>Undo this batch</Button>
          )}
        </BatchActions>
      </Stack>
    </Card>
  )
}

// Draft downloads for what's about to be paid: payroll memos, payment statements, learner list.
export function DraftButtons({ p, courses, label, rateMissing }: { p: PaymentsState; courses: Course[]; label: string; rateMissing: boolean }) {
  if (courses.length === 0) return null // nothing to preview, so nothing to offer
  return (
    <Menu position="bottom-start" shadow="md">
      <Menu.Target>
        <Button variant="default" leftSection={<IconDownload size={16} />} rightSection={<IconChevronDown size={14} />}>Draft downloads</Button>
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Item leftSection={<IconFileSpreadsheet size={14} />} disabled={rateMissing}
          onClick={() => downloadMemos(memoFromCourses(courses), new Date(), `payroll-memo-${label}-draft`)}>Draft Payroll memo (Excel)</Menu.Item>
        <Menu.Item leftSection={<IconFileText size={14} />} disabled={rateMissing}
          onClick={() => downloadInstructorMemos(memoFromCourses(courses).map((l) => ({ ...l, payment: 'Draft payment' })), new Date(),
            `payment-statements-${label}-draft`, `${seasonName(p.term!)} · DRAFT, not finalized`, p.format, p.style)}>
          Payment statements (draft)
        </Menu.Item>
        <Menu.Item leftSection={<IconDownload size={14} />} onClick={() => download(studentsCsv(courses), `registrations-${label}-draft.csv`)}>Registration list</Menu.Item>
      </Menu.Dropdown>
    </Menu>
  )
}

// Why something can't be paid yet: before the baseline, no instructor, no rate, no tutor ID.
export function Notes({ p }: { p: PaymentsState }) {
  const { day } = useDates()
  const waiting = p.courses.filter((c) => !c.payable)
  const unknown = p.courses.filter((c) => c.instructor === UNKNOWN)
  const noTutorId = p.due.filter((c) => !c.tutor_id)
  return (
    <>
      {waiting.length > 0 && (
        <Text size="sm" c="dimmed">Not payable until the baseline ({day(waiting[0].payable_from + 'T00:00')}): {waiting.map((c) => code(c)).join(', ')}.</Text>
      )}
      {unknown.length > 0 && (
        <Text size="sm" c="var(--app-warning)">
          {unknown.length} course{unknown.length > 1 ? 's have' : ' has'} no tutor: upload the Course offerings report for {p.term}.
        </Text>
      )}
      {p.missingRate && <Text size="sm" c="var(--app-warning)">A pay rate isn't set. Enter it in Settings (your name, top right) first.</Text>}
      {p.blockedByUnknown && <Text size="sm" c="var(--app-danger)">Finalizing is blocked until every course with registrations has a tutor (Courses tab or Course offerings report).</Text>}
      {noTutorId.length > 0 && (
        <Text size="sm" c="var(--app-warning)">
          {noTutorId.length} course{noTutorId.length > 1 ? 's have' : ' has'} no tutor ID, so the memo's ID column will be blank: {noTutorId.map((c) => code(c)).join(', ')}.
          Add them on the Courses tab (Import Payroll memo, or per course).
        </Text>
      )}
    </>
  )
}

// Outlook on the web, several tutors: one Open button each (a browser opens one new tab per click). Ticks off as you go.
export function MailQueue({ p }: { p: PaymentsState }) {
  const [opened, setOpened] = useState<string[]>([])
  const close = () => { p.setMailQueue([]); setOpened([]) }
  return (
    <Modal opened={p.mailQueue.length > 0} onClose={close} title={`Email ${p.mailQueue.length} tutors`}>
      <Stack>
        <Text size="sm">Each Open starts a filled-in message in Outlook on the web. Check it and press Send there.</Text>
        <Table verticalSpacing={4}>
          <Table.Tbody>
            {p.mailQueue.map((m) => (
              <Table.Tr key={m.name}>
                <Table.Td>{m.name}</Table.Td>
                <Table.Td ta="right">
                  <Button size="compact-sm" variant={opened.includes(m.name) ? 'light' : 'filled'} component="a" href={m.link} target="_blank" rel="noopener"
                    leftSection={opened.includes(m.name) ? <IconCheck size={14} /> : <IconExternalLink size={14} />}
                    onClick={() => setOpened([...opened, m.name])}>{opened.includes(m.name) ? 'Opened' : 'Open'}</Button>
                </Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
        <Group justify="space-between">
          <Text size="sm" c="dimmed">{opened.length} of {p.mailQueue.length} opened</Text>
          <Button variant="default" onClick={close}>Done</Button>
        </Group>
      </Stack>
    </Modal>
  )
}
