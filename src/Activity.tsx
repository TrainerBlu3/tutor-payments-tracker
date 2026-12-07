import { useEffect, useState } from 'react'
import { Badge, Button, Group, SegmentedControl, Stack, Table, Text, TextInput } from '@mantine/core'
import { PageHeader } from './lib/ui.tsx'
import { notifications } from '@mantine/notifications'
import { supabase } from './lib/supabase.ts'
import { useDates } from './lib/prefs.tsx'
import { wording } from './lib/messages.ts'
import { accountLabel } from './lib/usernames.ts'

// Everything anyone did, from the audit log (activity() in the database): uploads, payments, undos, paid marks, rates,
// archives, purges. Shared across users and computers, unlike the Messages panel. Newest first, 100 at a time.
type Entry = { id: number; at: string; action: string; detail: Record<string, unknown> | null; by_name: string | null }

const LABEL: Record<string, string> = {
  class_list_imported: 'Class list uploaded', class_list_deleted: 'Class list deleted', offerings_imported: 'Course offerings uploaded',
  payment_finalized: 'Payroll batch finalized', completions_finalized: 'Completion batch finalized', payment_undone: 'Payroll batch undone',
  base_list_undone: 'Base list undone', baseline_set: 'Baseline date set', instructor_marked_paid: 'Tutor marked submitted to Payroll',
  instructor_marked_unpaid: 'Tutor marked not submitted', pay_rate_changed: 'Tutor pay rate changed', course_kind_set: 'Rate type changed',
  course_instructor_set: 'Tutor details edited', payroll_memo_imported: 'Payroll memo imported', instructor_emails_imported: 'Tutor emails saved',
  instructor_email_removed: 'Tutor email removed', term_archived: 'Term archived', term_restored: 'Term restored', payment_data_purged: 'Payroll data purged', csv_exported: 'CSV exported',
  username_set: 'Username set', pay_period_start_set: 'Pay period start date set', password_reset_by_admin: 'Password reset by an admin',
  snapshot_created: 'Brightspace scan saved', comparison_created: 'Brightspace comparison made', course_added: 'Brightspace course added',
  course_removed: 'Brightspace course removed', course_renamed: 'Brightspace course renamed', course_archived: 'Brightspace course archived', course_restored: 'Brightspace course restored',
}
// Which group an action belongs to, for the filter. Anything else (Brightspace sync, scans) counts as "other".
const GROUP: Record<string, string> = {
  class_list_imported: 'uploads', class_list_deleted: 'uploads', offerings_imported: 'uploads', payroll_memo_imported: 'uploads', instructor_emails_imported: 'uploads',
  instructor_email_removed: 'settings',
  payment_finalized: 'payments', completions_finalized: 'payments', payment_undone: 'payments', base_list_undone: 'payments', baseline_set: 'payments',
  instructor_marked_paid: 'payments', instructor_marked_unpaid: 'payments', term_archived: 'payments', term_restored: 'payments', payment_data_purged: 'payments',
  pay_rate_changed: 'settings', course_kind_set: 'settings', course_instructor_set: 'settings',
}
const label = (a: string) => LABEL[a] ?? wording(a.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()))

// The detail as a short line: plain values as "key value", lists as how many, nested objects left out.
function summary(d: Entry['detail']) {
  if (!d) return ''
  return wording(Object.entries(d).flatMap(([k, v]) => {
    const key = k.replace(/_/g, ' ')
    if (v === null || v === '' || typeof v === 'object' && !Array.isArray(v)) return []
    if (Array.isArray(v)) return v.length ? [`${key}: ${v.length}`] : []
    return [`${key} ${v}`]
  }).join(' · '))
}

export default function Activity() {
  const { when } = useDates()
  const [rows, setRows] = useState<Entry[]>([])
  const [more, setMore] = useState(true)
  const [busy, setBusy] = useState(false)
  const [group, setGroup] = useState('all')
  const [query, setQuery] = useState('')

  async function load(before?: number) {
    setBusy(true)
    const { data, error } = await supabase.rpc('activity', { p_before: before ?? null, p_limit: 100 })
    setBusy(false)
    if (error) return notifications.show({ color: 'red', title: 'Could not load activity', message: error.message })
    setRows((r) => (before ? [...r, ...data] : data))
    setMore(data.length === 100)
  }
  useEffect(() => { load() }, [])

  const q = query.trim().toLowerCase()
  const shown = rows.filter((r) => (group === 'all' || (GROUP[r.action] ?? 'other') === group)
    && (!q || [label(r.action), summary(r.detail), r.by_name].some((v) => v?.toLowerCase().includes(q))))
  return (
    <Stack mt="xl">
      <PageHeader title="Activity" help="Everything anyone has done in the app, newest first. It can't be edited or deleted.">
          <SegmentedControl data-guide="activity-filter" value={group} onChange={setGroup} aria-label="Show"
            data={[{ value: 'all', label: 'All' }, { value: 'uploads', label: 'Uploads' }, { value: 'payments', label: 'Payments' },
              { value: 'settings', label: 'Settings' }, { value: 'other', label: 'Other' }]} />
          <TextInput wrapperProps={{ 'data-guide': 'activity-search' }} w={220} aria-label="Search" placeholder="Search tutor, term, person…" value={query} onChange={(e) => setQuery(e.currentTarget.value)} />
          <Button variant="default" onClick={() => load()} loading={busy && rows.length === 0}>Refresh</Button>
      </PageHeader>
      <div data-guide="activity-table"><Table.ScrollContainer minWidth={700} maxHeight="70vh">
        <Table striped highlightOnHover stickyHeader>
          <Table.Thead>
            <Table.Tr><Table.Th w={190}>When</Table.Th><Table.Th w={180}>Who</Table.Th><Table.Th>What</Table.Th></Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {shown.map((r) => (
              <Table.Tr key={r.id}>
                <Table.Td><Text size="sm">{when(r.at)}</Text></Table.Td>
                <Table.Td><Text size="sm" c={r.by_name ? undefined : 'dimmed'}>{r.by_name ? accountLabel(r.by_name) : 'System (nightly sync)'}</Text></Table.Td>
                <Table.Td>
                  <Group gap="xs" wrap="nowrap" align="start">
                    <Text size="sm" fw={600} style={{ whiteSpace: 'nowrap' }}>{label(r.action)}</Text>
                    {['payment_undone', 'base_list_undone', 'class_list_deleted', 'payment_data_purged'].includes(r.action) && <Badge size="xs" color="orange" variant="light">undo</Badge>}
                  </Group>
                  {summary(r.detail) && <Text size="xs" c="dimmed">{summary(r.detail)}</Text>}
                </Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      </Table.ScrollContainer></div>
      {shown.length === 0 && !busy && <Text c="dimmed" size="sm">Nothing matches.</Text>}
      {more && <Button variant="subtle" loading={busy && rows.length > 0} onClick={() => load(rows.at(-1)?.id)}>Load older activity</Button>}
    </Stack>
  )
}
