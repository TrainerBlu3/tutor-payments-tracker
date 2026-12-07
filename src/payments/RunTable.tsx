import { Fragment, useState } from 'react'
import { Button, Group, Table, Text } from '@mantine/core'
import { IconChevronDown, IconChevronRight, IconChevronUp, IconCircleCheck, IconMail } from '@tabler/icons-react'
import { supabase } from '../lib/supabase.ts'
import { byName, code, fail, money, sum, type RunCourse } from './shared.ts'

// A finalized payment: instructors (with a paid/unpaid switch, green when paid) → their courses → the learners paid for.
// Learners are fetched per instructor when opened, so a big base list doesn't hit the API's row limit.
export default function RunTable({ run, rows, onPaid, onStatement, onEmail }: {
  run: string; rows: RunCourse[]; onPaid: (instructor: string, paid: boolean) => void
  onStatement: (instructor: string) => void; onEmail: (instructor: string) => void
}) {
  const [open, setOpen] = useState<string[]>([])
  const [shown, setShown] = useState<string | null>(null)
  const [learners, setLearners] = useState<Record<string, { crn: string; student_id: string; name: string }[]>>({})
  const names = [...new Set(rows.map((c) => c.instructor))].sort(byName)

  async function toggle(name: string) {
    if (open.includes(name)) return setOpen(open.filter((n) => n !== name))
    setOpen([...open, name])
    if (learners[name]) return
    const { data, error } = await supabase.from('pay_run_lines').select('crn, student_id, name')
      .eq('run_id', run).eq('instructor', name).order('name')
    if (error) return fail('Could not load registrations', error)
    setLearners((l) => ({ ...l, [name]: data }))
  }

  return (
    <Table.ScrollContainer minWidth={640}>
      <Table verticalSpacing="xs" withTableBorder highlightOnHover>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Tutor</Table.Th><Table.Th>Courses</Table.Th><Table.Th ta="right">Registrations</Table.Th>
            <Table.Th ta="right">Amount</Table.Th><Table.Th ta="right">Submitted?</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {names.map((name) => {
            const mine = rows.filter((c) => c.instructor === name)
            const paid = mine[0].paid
            const isOpen = open.includes(name)
            return (
              <Fragment key={name}>
                <Table.Tr bg={paid ? 'var(--mantine-color-green-light)' : undefined} style={{ cursor: 'pointer' }}
                  aria-expanded={isOpen} onClick={() => toggle(name)}>
                  <Table.Td>
                    <Group gap="xs" wrap="nowrap">
                      {isOpen ? <IconChevronDown size={16} color="var(--mantine-color-dimmed)" aria-hidden /> : <IconChevronRight size={16} color="var(--mantine-color-dimmed)" aria-hidden />}
                      <Text fw={600} size="sm">{name}</Text>
                    </Group>
                  </Table.Td>
                  <Table.Td><Text size="sm">{mine.map((c) => `${code(c)} (${c.students})`).join(', ')}</Text></Table.Td>
                  <Table.Td ta="right">{sum(mine, (c) => c.students)}</Table.Td>
                  <Table.Td ta="right" fw={600}>{money(sum(mine, (c) => Number(c.amount)))}</Table.Td>
                  <Table.Td ta="right" onClick={(e) => e.stopPropagation()}>
                    <Group gap="xs" justify="end" wrap="nowrap">
                      <Button size="compact-sm" variant="subtle" aria-label={`Download ${name}'s statement`}
                        onClick={() => onStatement(name)}>Statement</Button>
                      <Button size="compact-sm" variant="subtle" aria-label={`Email ${name} their statement`} leftSection={<IconMail size={14} />} onClick={() => onEmail(name)}>Email</Button>
                      <PaidButton name={name} paid={paid} onClick={() => onPaid(name, !paid)} />
                    </Group>
                  </Table.Td>
                </Table.Tr>
                {isOpen && (
                  <Table.Tr>
                    <Table.Td colSpan={5} pl="xl">
                      <Table verticalSpacing={4}>
                        <Table.Tbody>
                          {mine.map((c) => {
                            const key = name + c.crn
                            const list = (learners[name] ?? []).filter((l) => l.crn === c.crn)
                            return (
                              <Fragment key={key}>
                                <Table.Tr>
                                  <Table.Td>{code(c)} <Text span size="xs" c="dimmed">CRN {c.crn}</Text></Table.Td>
                                  <Table.Td><Text size="sm" c="dimmed">{({ vocational: 'Vocational', completion: 'Completion', completion_vocational: 'Completion (vocational)' } as Record<string, string>)[c.kind] ?? 'Faculty'}</Text></Table.Td>
                                  <Table.Td>
                                    <Button size="compact-sm" variant="subtle" onClick={() => setShown(shown === key ? null : key)}
                                      aria-expanded={shown === key} rightSection={shown === key ? <IconChevronUp size={14} /> : <IconChevronDown size={14} />}>{c.students} registrations</Button>
                                  </Table.Td>
                                  <Table.Td>× {money(Number(c.rate))}</Table.Td>
                                  <Table.Td ta="right">{money(Number(c.amount))}</Table.Td>
                                </Table.Tr>
                                {shown === key && (
                                  <Table.Tr>
                                    <Table.Td colSpan={5}>
                                      <Text size="sm" c="dimmed">
                                        {learners[name] ? list.map((l) => `${l.name} (${l.student_id})`).join(', ') : 'Loading…'}
                                      </Text>
                                    </Table.Td>
                                  </Table.Tr>
                                )}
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
          <Table.Tr fw={700}>
            <Table.Td>Total ({names.length} tutors)</Table.Td><Table.Td />
            <Table.Td ta="right">{sum(rows, (c) => c.students)}</Table.Td>
            <Table.Td ta="right">{money(sum(rows, (c) => Number(c.amount)))}</Table.Td>
            <Table.Td ta="right"><Text size="sm" c="dimmed">{names.filter((n) => rows.find((r) => r.instructor === n)!.paid).length} of {names.length} submitted</Text></Table.Td>
          </Table.Tr>
        </Table.Tbody>
      </Table>
    </Table.ScrollContainer>
  )
}

export function PaidButton({ name, paid, onClick }: { name: string; paid: boolean; onClick: () => void }) {
  return (
    <Button size="compact-sm" color={paid ? 'green' : 'gray'} variant={paid ? 'filled' : 'outline'} onClick={onClick}
      leftSection={paid ? <IconCircleCheck size={14} /> : undefined}
      aria-label={`${name}: ${paid ? 'submitted to Payroll, click to mark not submitted' : 'not submitted, click to mark submitted to Payroll'}`}>
      {paid ? 'Submitted' : 'Not submitted'}
    </Button>
  )
}
