import { useState } from 'react'
import { DatePickerInput } from '@mantine/dates'
import { Accordion, Button, Card, Group, MultiSelect, Stack, Table, Text } from '@mantine/core'
import { Help } from '../lib/ui.tsx'
import { IconArrowBackUp, IconCircleCheck } from '@tabler/icons-react'
import { supabase } from '../lib/supabase.ts'
import { useDates } from '../lib/prefs.tsx'
import { code, sum, type Course } from './shared.ts'
import PreviewTable from './PreviewTable.tsx'
import RunTable from './RunTable.tsx'
import { BatchActions, DraftButtons, Notes } from './PaymentParts.tsx'
import type { PaymentsState } from './usePayments.ts'

// Sub-tab 1: the baseline date, then either the base list (payment 1) once set, or the preview to set it from.
export default function BaseListTab({ p }: { p: PaymentsState }) {
  const { day } = useDates()
  const { base, term, archived } = p
  const locked = !!base || archived
  return (
    <>
      <Card withBorder mb="md" py="sm" data-guide="payments-baseline">
        <Group justify="space-between" align="center">
          <div>
            <Group gap={4}>
              <Text fw={600}>Baseline date</Text>
              <Help>The date the list counts as stable, normally day 18 of the term. Registrations withdrawn on or before it are never claimed;
                any registration on the list at the baseline is claimed, even if it's dropped later. It locks when the base list is set: undo
                the base list to change it. If it isn't set, each course uses its start date + 18 days.</Help>
              {locked && <Text size="sm" ml={4}>{p.baseline ? day(p.baseline + 'T00:00') : 'Not set'} · Locked</Text>}
            </Group>
            {!locked && !p.baseline && <Text size="sm" c="var(--app-warning)">Not set: using each course's start date + 18 days.</Text>}
          </div>
          {!locked && (
            <Group align="end">
              <DatePickerInput w={200} placeholder="Pick a date" value={p.baselineDraft} onChange={p.setBaselineDraft} aria-label="Baseline date" />
              <Button variant="default" disabled={!p.baselineDraft || p.baselineDraft === p.baseline} loading={p.busy === 'baseline'}
                onClick={() => p.act('baseline', () => supabase.rpc('set_term_baseline', { p_term: term, p_date: p.baselineDraft }), 'Baseline saved')}>
                Save
              </Button>
            </Group>
          )}
        </Group>
      </Card>
      {base ? (
        <Stack>
          <Group gap={4}>
            <Text size="sm">Set {day(base.created_at)}, from the class list of {day(base.report.as_of)}.</Text>
            <Help>Everyone on it was claimed in Payroll batch 1. Later class lists are compared against it, so nobody is claimed twice.</Help>
          </Group>
          <RunTable run={base.id} rows={p.summaries[base.id] ?? []} onPaid={(i, paid) => p.setPaid(base.id, i, paid)} onStatement={(i) => p.statements(base.id, i)} onEmail={(i) => p.emailStatements(base.id, i)} />
          <BatchActions p={p} run={base}>
            {p.later.length === 0 && !archived && (
              <Button ml="auto" size="xs" variant="subtle" color="red" leftSection={<IconArrowBackUp size={14} />} onClick={() => p.setConfirm('undo')}>Undo base list</Button>
            )}
          </BatchActions>
        </Stack>
      ) : (
        <Stack>
          {p.courses[0] && <Text size="sm">Preview from the class list of {day(p.courses[0].as_of)}.</Text>}
          <Notes p={p} />
          {Object.keys(p.paidCounts).length > 0 && <LateRegistrations p={p} />}
          <PreviewTable courses={p.baseDue} onKind={p.setKind} fresh={p.fresh} />
          <Group>
            <Button leftSection={<IconCircleCheck size={16} />} disabled={archived || p.due.length === 0 || p.missingRate || p.blockedByUnknown} onClick={() => p.setConfirm('base')}>Set as base list</Button>
            <DraftButtons p={p} courses={p.baseDue} label={`${term}-base`} rateMissing={p.missingRate} />
          </Group>
        </Stack>
      )}
    </>
  )
}

// Transition terms (paid outside the app at day 18): tick the RE learners who registered late so they're paid as new learners.
// Collapsed to one line; opened, it lists only courses that need a look (more learners than paid, or already ticked),
// with the rest of the RE courses one click away.
function LateRegistrations({ p }: { p: PaymentsState }) {
  const { paidCounts, late } = p
  const [all, setAll] = useState(false)
  const extra = (c: Course) => c.students.length - paidCounts[c.crn]
  const candidates = [...p.due].filter((c) => paidCounts[c.crn] !== undefined && (late[c.crn]?.length || c.students.some((x) => x.code === 'RE')))
    .sort((a, b) => extra(b) - extra(a) || code(a).localeCompare(code(b)))
  const flagged = candidates.filter((c) => extra(c) > 0 || late[c.crn]?.length)
  const shown = all ? candidates : flagged
  const ticked = sum(Object.values(late), (ids) => ids.length)
  const tickedCourses = Object.values(late).filter((ids) => ids.length).length
  return (
    <Accordion variant="contained" data-guide="payments-late">
      <Accordion.Item value="late">
        <Accordion.Control>
          <Text fw={600} size="sm">Late registrations: {ticked} ticked in {tickedCourses} course{tickedCourses === 1 ? '' : 's'}</Text>
          <Text size="xs" c="dimmed">{sum(Object.values(paidCounts), (n) => n)} already paid outside the app</Text>
        </Accordion.Control>
        <Accordion.Panel>
          <Stack gap="xs">
            <Text size="xs" c="dimmed">Ticked ones stay out of the base list and show up under New registrations. Late registrations have code <b>RE</b>.</Text>
            <Table verticalSpacing={4}>
              <Table.Tbody>
                {shown.map((c) => {
                  const k = extra(c)
                  const picked = late[c.crn] ?? []
                  const options = c.students.filter((x) => x.code === 'RE' || picked.includes(x.student_id))
                  return (
                    <Table.Tr key={c.crn}>
                      <Table.Td w={190}>
                        <Text size="sm" fw={600}>{code(c)}</Text>
                        <Text size="xs" c={k > 0 ? 'var(--app-warning)' : 'dimmed'}>paid {paidCounts[c.crn]}, now {c.students.length}{k > 0 ? ` · ${k} late` : ''}</Text>
                      </Table.Td>
                      <Table.Td>
                        <MultiSelect size="xs" value={picked} aria-label={`Late registrations in ${code(c)}`} searchable clearable
                          placeholder={`${options.length} RE registration${options.length === 1 ? '' : 's'}`}
                          onChange={(ids) => p.setLate({ ...late, [c.crn]: ids })}
                          data={options.map((x) => ({ value: x.student_id, label: `${x.name} (${x.student_id})${x.code === 'RE' ? '' : ' · ' + (x.code ?? '?')}` }))} />
                        {k > 0 && picked.length < k && <Text size="xs" c="var(--app-warning)">At least {k} late; {picked.length} ticked.</Text>}
                      </Table.Td>
                    </Table.Tr>
                  )
                })}
              </Table.Tbody>
            </Table>
            {candidates.length > flagged.length && (
              <Button size="compact-xs" variant="subtle" onClick={() => setAll(!all)}>
                {all ? 'Show only courses to review' : `Show all ${candidates.length} courses with RE registrations (a late registration can hide behind a drop)`}
              </Button>
            )}
          </Stack>
        </Accordion.Panel>
      </Accordion.Item>
    </Accordion>
  )
}
