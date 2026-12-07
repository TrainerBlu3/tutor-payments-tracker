import { useEffect, useState } from 'react'
import { DatePickerInput } from '@mantine/dates'
import { Accordion, Anchor, Badge, Button, Card, Group, Popover, SegmentedControl, Select, Stack, Table, Tabs, Text } from '@mantine/core'
import { PageHeader } from '../lib/ui.tsx'
import { IconDownload, IconSettings } from '@tabler/icons-react'
import { supabase } from '../lib/supabase.ts'
import { useDates, usePrefs } from '../lib/prefs.tsx'
import { termName } from '../lib/terms.tsx'
import { downloadMemos, memoFromRun, money, sum, type Run } from './shared.ts'
import { usePayments, type PaymentsState } from './usePayments.ts'
import Uploads from './Uploads.tsx'
import BaseListTab from './BaseListTab.tsx'
import NewLearnersTab from './NewLearnersTab.tsx'
import CompletionsTab from './CompletionsTab.tsx'
import TermInstructors from './TermInstructors.tsx'
import ConfirmModals from './ConfirmModals.tsx'
import { MailQueue } from './PaymentParts.tsx'
import { groupByPeriod, localDay, memoRows } from './periods.ts'
import { nextStep } from './nextStep.ts'
import type { PaymentsGuideContext } from '../guides/paymentsGuide.ts'

// The Payments tab: term picker, uploads, what to do next, and the sub-tabs (one file each). State and actions live in usePayments.
// Rules and data flow: see "Pay rules" in README.md.
export default function Payments({ guideSubTab, onGuideOpen, onGuideContext }: { guideSubTab: string | null; onGuideOpen: () => void; onGuideContext: (context: PaymentsGuideContext) => void }) {
  const p = usePayments()
  const { term, terms, archived, base, due, dueDone } = p
  const { setTab } = p
  useEffect(() => { if (guideSubTab) setTab(guideSubTab) }, [guideSubTab, setTab])
  const paidOutside = Object.keys(p.paidCounts).length > 0
  const unsubmitted = (rows: { instructor: string; paid: boolean }[]) => rows.filter((r) => !r.paid).map((r) => r.instructor)
  const next = nextStep({
    hasCourses: p.courses.length > 0, hasBase: !!base, paidOutside, archived,
    due: sum(base ? due : p.baseDue, (c) => c.students.length), completions: sum(dueDone, (c) => c.students.length),
    baseNotSubmitted: base ? new Set(unsubmitted(p.summaries[base.id] ?? [])).size : 0,
    notSubmitted: new Set(p.runs.flatMap((r) => unsubmitted(p.summaries[r.id] ?? []))).size,
  })
  useEffect(() => onGuideContext({ hasTerm: !!term, hasBase: !!base, archived, paidOutside }), [!!term, !!base, archived, paidOutside, onGuideContext])
  return (
    <Stack mt="xl" gap="lg">
      <PageHeader title="Payments"
        help="Tutor pay is per registration. Each term starts with the base list, then new registrations and completions as they come in. The Payroll memo tab has what goes to Payroll, one memo per pay period.">
          {terms && terms.length > 0 && (
            <Select wrapperProps={{ 'data-guide': 'payments-term' }} aria-label="Term" w={240} value={term} allowDeselect={false}
              onChange={(t) => { p.setTerm(t); if (t) p.loadTerm(t) }}
              data={terms.map((t) => ({ value: t.term, label: termName(t.term) + (t.archived ? ' · archived' : '') }))} />
          )}
          <Button data-guide="payments-guide-button" variant="default" onClick={onGuideOpen}>Payments guide</Button>
      </PageHeader>

      <Uploads term={term} terms={terms} uploads={p.uploads} onUploaded={p.loadTerms} />

      {term && (
        <>
          {next && (
            <Group justify="space-between" gap="sm" px="md" py="xs" bg="var(--mantine-color-gray-light)" style={{ borderRadius: 'var(--mantine-radius-md)' }}>
              <Text size="sm" fw={500}>{next.text}</Text>
              {next.tab && next.tab !== p.tab && <Button size="xs" variant="default" onClick={() => setTab(next.tab!)}>{next.action}</Button>}
            </Group>
          )}
          {archived && (
            <Card withBorder bg="var(--mantine-color-gray-light)">
              <Group justify="space-between">
                <Text size="sm">{termName(term)} is archived. New registrations are blocked; completions can still be finalized.</Text>
                <Button size="xs" variant="default" loading={p.busy === 'archive'}
                  onClick={() => p.act('archive', () => supabase.rpc('set_term_archived', { p_term: term, p_archived: false }), 'Term restored')}>Restore term</Button>
              </Group>
            </Card>
          )}

          <Tabs value={p.tab} onChange={p.setTab}>
            <Group gap="sm" align="end" wrap="wrap">
              <Tabs.List style={{ flex: 1 }}>
                <Tabs.Tab value="base" data-guide="payments-base-tab">Base list {base && <Badge size="xs" color="green" ml={4}>set</Badge>}</Tabs.Tab>
                <Tabs.Tab value="new" data-guide="payments-new-tab">New registrations {base && due.length > 0 && !archived && <Badge size="xs" ml={4}>{sum(due, (c) => c.students.length)}</Badge>}</Tabs.Tab>
                <Tabs.Tab value="completions" data-guide="payments-completions-tab">Completions {dueDone.length > 0 && <Badge size="xs" ml={4}>{sum(dueDone, (c) => c.students.length)}</Badge>}</Tabs.Tab>
                <Tabs.Tab value="instructors" data-guide="payments-tutors-tab">Tutors this term</Tabs.Tab>
                <Tabs.Tab value="memo" data-guide="payments-memo-tab">Payroll memo</Tabs.Tab>
              </Tabs.List>
              <StatementOptions p={p} />
            </Group>
            <Tabs.Panel value="base" pt="md"><BaseListTab p={p} /></Tabs.Panel>
            <Tabs.Panel value="new" pt="md"><NewLearnersTab p={p} /></Tabs.Panel>
            <Tabs.Panel value="completions" pt="md"><CompletionsTab p={p} /></Tabs.Panel>
            <Tabs.Panel value="instructors" pt="md">
              <TermInstructors runs={p.runs} summaries={p.summaries} trail={p.trail} onPaid={p.setPaid} onStatement={(i) => p.statements(undefined, i)} onEmail={(i) => p.emailStatements(undefined, i)} />
            </Tabs.Panel>
            <Tabs.Panel value="memo" pt="md"><PayPeriodMemo p={p} /></Tabs.Panel>
          </Tabs>

          <UploadedLists p={p} />

          <Group justify="space-between">
            {!archived ? <Button data-guide="payments-archive" variant="default" size="xs" onClick={() => p.setConfirm('archive')}>Archive {termName(term)}…</Button> : <span />}
            {p.isAdmin ? <Button variant="subtle" color="red" size="xs" onClick={() => p.setConfirm('purge')}>Purge all Payroll data…</Button> : <span />}
          </Group>
        </>
      )}
      <ConfirmModals p={p} />
      <MailQueue p={p} />
    </Stack>
  )
}

// How statements and emails are built, for every statement button on the page. Remembered in this browser.
function StatementOptions({ p }: { p: PaymentsState }) {
  const { setPref } = usePrefs()
  return (
    <Popover position="bottom-end" shadow="md" withArrow>
      <Popover.Target>
        <Button data-guide="payments-statements" size="xs" variant="subtle" color="gray" leftSection={<IconSettings size={14} />}>Statement options</Button>
      </Popover.Target>
      <Popover.Dropdown>
        <Stack gap="sm">
          <div>
            <Text size="xs" fw={600} mb={4}>Format</Text>
            <SegmentedControl size="xs" value={p.format} onChange={(v) => setPref('statementFormat', v as 'html' | 'csv')}
              data={[{ value: 'html', label: 'Web page' }, { value: 'csv', label: 'Excel' }]} aria-label="Statement format" />
          </div>
          <div>
            <Text size="xs" fw={600} mb={4}>Include</Text>
            <SegmentedControl size="xs" value={p.show} onChange={(v) => setPref('statementShow', v as 'all' | 'paid' | 'unpaid')}
              data={[{ value: 'all', label: 'All' }, { value: 'paid', label: 'Submitted' }, { value: 'unpaid', label: 'Not submitted' }]} aria-label="Include submitted, not submitted or all payments" />
          </div>
          <div>
            <Text size="xs" fw={600} mb={4}>Email with</Text>
            <SegmentedControl size="xs" value={p.emailVia} onChange={(v) => setPref('emailVia', v as 'web' | 'desktop')}
              data={[{ value: 'web', label: 'Outlook web' }, { value: 'desktop', label: 'Outlook desktop' }]} aria-label="Email via Outlook on the web or Outlook desktop" />
          </div>
        </Stack>
      </Popover.Dropdown>
    </Popover>
  )
}

// The one-click download the office sends Payroll: the overall memo (every tutor, Excel) for one pay period — the
// payments finalized in those 14 days, registrations and completions together, totals for that period only.
// Periods count from the base list day, or from a start date the office sets to match Payroll's calendar.
function PayPeriodMemo({ p }: { p: PaymentsState }) {
  const [picked, setPicked] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState<string | null>(null)
  const nice = (d: string, year = false) => new Date(d + 'T00:00').toLocaleDateString('en-CA', { month: 'short', day: 'numeric', ...(year ? { year: 'numeric' } : {}) })
  const anchor = p.periodStart ?? (p.base ? localDay(p.base.created_at) : null)
  const rowsFor = (r: Run) => memoRows(r, p.summaries[r.id] ?? [], p.paidCounts)
  const groups = anchor ? groupByPeriod(p.runs.filter((r) => rowsFor(r).length > 0), anchor) : []
  const today = localDay(new Date().toISOString())
  const label = (g: (typeof groups)[number]) => `${nice(g.period.start)} – ${nice(g.period.end, true)}${today >= g.period.start && today <= g.period.end ? ' (current)' : ''}`
  const chosen = groups.find((g) => g.period.start === picked) ?? groups[0]
  const rows = chosen ? chosen.runs.flatMap(rowsFor) : []
  const tutors = new Set(rows.map((r) => r.instructor)).size
  const leftOut = p.base ? sum(p.summaries[p.base.id] ?? [], (r) => r.students) - sum(rowsFor(p.base), (r) => r.students) : 0
  const kinds = { base: 'base list', new_learners: 'new registrations', completion: 'completions' } as Record<string, string>
  function download() {
    if (!chosen) return
    const date = today <= chosen.period.end ? new Date() : new Date(chosen.period.end + 'T12:00') // a past period is dated its last day
    downloadMemos(chosen.runs.flatMap((r) => memoFromRun(rowsFor(r))), date, `payroll-memo-${p.term}-${chosen.period.start}-to-${chosen.period.end}`)
  }
  return (
    <Card withBorder radius="md" p="md" data-guide="payments-memo">
      <Stack gap="sm">
        <Group align="end" wrap="wrap">
          {groups.length > 0 && (
            <Select w={250} label="Pay period" value={chosen?.period.start ?? null} allowDeselect={false} onChange={setPicked}
              data={groups.map((g) => ({ value: g.period.start, label: label(g) }))} />
          )}
          {anchor && <Anchor component="button" size="sm" mb={8} onClick={() => { setDraft(anchor); setEditing(!editing) }}>Change start date</Anchor>}
        </Group>
        <div>
          <Text size="sm">
            {chosen ? `${chosen.runs.length} batch${chosen.runs.length === 1 ? '' : 'es'} (${[...new Set(chosen.runs.map((r) => kinds[r.kind]))].join(', ')}) · ${tutors} tutor${tutors === 1 ? '' : 's'} · ${money(sum(rows, (r) => Number(r.amount)))}`
              : p.base ? 'Nothing to send to Payroll yet.' : 'Set the base list first.'}
          </Text>
          {leftOut > 0 && (
            <Text size="sm" c="var(--app-warning)">
              Leaves out {leftOut} base list registration{leftOut === 1 ? '' : 's'} already paid outside the app (from the Payroll memo imported in Courses).
            </Text>
          )}
        </div>
        <Group><Button disabled={!chosen} leftSection={<IconDownload size={16} />} onClick={download}>Download Payroll memo</Button></Group>
        {editing && (
          <Group align="end">
            <DatePickerInput w={200} size="xs" label="Periods start on" value={draft} onChange={setDraft} />
            <Button size="xs" disabled={!draft} loading={p.busy === 'period'}
              onClick={async () => { await p.act('period', () => supabase.rpc('set_pay_period_start', { p_term: p.term, p_date: draft }), 'Pay period start saved'); setEditing(false); setPicked(null) }}>Save</Button>
            {p.periodStart && (
              <Button size="xs" variant="subtle" loading={p.busy === 'period'}
                onClick={async () => { await p.act('period', () => supabase.rpc('set_pay_period_start', { p_term: p.term, p_date: null }), 'Back to the base list day'); setEditing(false); setPicked(null) }}>
                Use the base list day
              </Button>
            )}
          </Group>
        )}
      </Stack>
    </Card>
  )
}

// The term's uploaded class lists, each deletable while no payment was built from it.
function UploadedLists({ p }: { p: PaymentsState }) {
  const { when } = useDates()
  if (p.uploads.length === 0) return null
  return (
    <Accordion variant="contained">
      <Accordion.Item value="uploads">
        <Accordion.Control>
          <Text fw={600} size="sm">Uploaded class lists ({p.uploads.length})</Text>
        </Accordion.Control>
        <Accordion.Panel>
          <Table verticalSpacing={4}>
            <Table.Tbody>
              {p.uploads.map((u) => (
                <Table.Tr key={u.id}>
                  <Table.Td>Data as of {when(u.as_of)}</Table.Td>
                  <Table.Td>{u.enrolments} registrations{u.has_grades ? ' · grades' : ''}</Table.Td>
                  <Table.Td ta="right">
                    {p.runs.some((r) => r.report_id === u.id) ? <Text size="xs" c="dimmed">used by a batch</Text> : (
                      <Button size="compact-xs" variant="subtle" color="red" loading={p.busy === 'del' + u.id}
                        onClick={() => window.confirm(`Delete the class list with data as of ${when(u.as_of)}? It can be uploaded again later.`)
                          && p.act('del' + u.id, () => supabase.rpc('delete_class_list', { p_report_id: u.id }), 'Class list deleted')}>Delete</Button>
                    )}
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </Accordion.Panel>
      </Accordion.Item>
    </Accordion>
  )
}
