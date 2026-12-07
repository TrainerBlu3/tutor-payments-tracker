import { Fragment, useState } from 'react'
import { Button, Group, Table, Text } from '@mantine/core'
import { IconChevronDown, IconChevronRight, IconCircleCheck, IconFileText, IconMail } from '@tabler/icons-react'
import { useDates } from '../lib/prefs.tsx'
import { accountLabel } from '../lib/usernames.ts'
import { byName, code, money, sum, type Run, type RunCourse, type Trail } from './shared.ts'
import { PaidButton } from './RunTable.tsx'

// The semester per instructor, in fixed columns however many payments there are: base list, new learners and completions
// (each summed over its payments, green once all are paid), total and owed. Click a row for each payment and its paid switch.
export default function TermInstructors({ runs, summaries, trail, onPaid, onStatement, onEmail }: {
  runs: Run[]; summaries: Record<string, RunCourse[]>; trail: Trail[]; onPaid: (run: string, instructor: string, paid: boolean) => void
  onStatement: (instructor?: string) => void // the term's payments as cheques, all instructors or one
  onEmail: (instructor?: string) => void // the same as Outlook drafts
}) {
  const { day, when } = useDates()
  const [open, setOpen] = useState<string[]>([])
  if (runs.length === 0) return <Text c="dimmed">No Payroll batch this term yet. Set the base list first.</Text>
  const names = [...new Set(runs.flatMap((r) => (summaries[r.id] ?? []).map((c) => c.instructor)))].sort(byName)
  const linesOf = (r: Run, name: string) => (summaries[r.id] ?? []).filter((c) => c.instructor === name)
  const kinds = [['base', 'Base list'], ['new_learners', 'New registrations'], ['completion', 'Completions']] as const
  const label = Object.fromEntries(kinds) as Record<string, string>

  return (
    <>
    <Group justify="end" mb="xs">
      <Button size="xs" variant="default" leftSection={<IconFileText size={14} />} onClick={() => onStatement()}>Term payment statements (all tutors)</Button>
      <Button size="xs" variant="default" leftSection={<IconMail size={14} />} onClick={() => onEmail()}>Email term statements</Button>
    </Group>
    <Table.ScrollContainer minWidth={760} maxHeight="70vh">
      <Table withTableBorder withColumnBorders highlightOnHover stickyHeader>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Tutor</Table.Th>
            {kinds.map(([k, l]) => <Table.Th key={k} ta="center">{l}</Table.Th>)}
            <Table.Th ta="right">Total</Table.Th><Table.Th ta="right">Not submitted</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {names.map((name) => {
            const mine = runs.filter((r) => linesOf(r, name).length > 0)
            const all = mine.flatMap((r) => linesOf(r, name))
            const owed = all.filter((c) => !c.paid)
            const isOpen = open.includes(name)
            const lastPaid = trail.filter((t) => t.instructor === name && t.paid).at(-1)
            return (
              <Fragment key={name}>
                <Table.Tr style={{ cursor: 'pointer' }} aria-expanded={isOpen}
                  onClick={() => setOpen(isOpen ? open.filter((n) => n !== name) : [...open, name])}>
                  <Table.Td>
                    <Group gap="xs" wrap="nowrap">
                      {isOpen ? <IconChevronDown size={16} color="var(--mantine-color-dimmed)" aria-hidden /> : <IconChevronRight size={16} color="var(--mantine-color-dimmed)" aria-hidden />}
                      <Text fw={600} size="sm">{name}</Text>
                    </Group>
                  </Table.Td>
                  {kinds.map(([k]) => {
                    const lines = mine.filter((r) => r.kind === k).flatMap((r) => linesOf(r, name))
                    if (lines.length === 0) return <Table.Td key={k} ta="center" c="dimmed">-</Table.Td>
                    const paid = lines.every((c) => c.paid)
                    return (
                      <Table.Td key={k} ta="center" bg={paid ? 'var(--mantine-color-green-light)' : undefined}>
                        <Text size="sm">{sum(lines, (c) => c.students)} · {money(sum(lines, (c) => Number(c.amount)))}</Text>
                        {paid && <Group gap={4} c="var(--app-done)"><IconCircleCheck size={14} /><Text size="xs" c="var(--app-done)">Submitted</Text></Group>}
                      </Table.Td>
                    )
                  })}
                  <Table.Td ta="right" fw={700}>{money(sum(all, (c) => Number(c.amount)))}</Table.Td>
                  <Table.Td ta="right" c={owed.length ? 'var(--app-warning)' : 'var(--app-done)'} fw={600}>
                    {owed.length ? money(sum(owed, (c) => Number(c.amount))) : 'All submitted'}
                    {lastPaid && <Text size="xs" c="dimmed" fw={400}>last submitted {day(lastPaid.at)}</Text>}
                    <Button size="compact-xs" variant="subtle" aria-label={`Download ${name}'s payment statement`}
                      onClick={(e) => { e.stopPropagation(); onStatement(name) }}>Statement</Button>
                    <Button size="compact-xs" variant="subtle" aria-label={`Email ${name} their term statement`}
                      onClick={(e) => { e.stopPropagation(); onEmail(name) }}>Email</Button>
                  </Table.Td>
                </Table.Tr>
                {isOpen && (
                  <Table.Tr>
                    <Table.Td colSpan={6} pl="xl">
                      <Table verticalSpacing={4}>
                        <Table.Tbody>
                          {mine.map((r) => {
                            const lines = linesOf(r, name)
                            const paid = lines[0].paid
                            const events = trail.filter((t) => t.run_id === r.id && t.instructor === name)
                            return (
                              <Fragment key={r.id}>
                                <Table.Tr bg={paid ? 'var(--mantine-color-green-light)' : undefined}>
                                  <Table.Td>{label[r.kind]}</Table.Td>
                                  <Table.Td><Text size="sm" c="dimmed">class list of {day(r.report.as_of)}</Text></Table.Td>
                                  <Table.Td><Text size="sm">{lines.map((c) => `${code(c)} (${c.students})`).join(', ')}</Text></Table.Td>
                                  <Table.Td ta="right">{money(sum(lines, (c) => Number(c.amount)))}</Table.Td>
                                  <Table.Td ta="right"><PaidButton name={name} paid={paid} onClick={() => onPaid(r.id, name, !paid)} /></Table.Td>
                                </Table.Tr>
                                <Table.Tr>
                                  <Table.Td colSpan={5} pt={0}>
                                    <Text size="xs" c="dimmed">
                                      Finalized {when(r.created_at)}
                                      {events.map((e) => ` · ${e.paid ? 'marked submitted' : 'marked not submitted'} ${when(e.at)}${e.by_name ? ` by ${accountLabel(e.by_name)}` : ''}`).join('')}
                                      {events.length === 0 && ' · not submitted to Payroll yet'}
                                    </Text>
                                  </Table.Td>
                                </Table.Tr>
                              </Fragment>
                            )
                          })}
                        </Table.Tbody>
                      </Table>
                    </Table.Td>
                  </Table.Tr>
                )}
              </Fragment>
            )
          })}
        </Table.Tbody>
      </Table>
    </Table.ScrollContainer>
    </>
  )
}
