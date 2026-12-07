import { Fragment, useState } from 'react'
import { Badge, Button, Group, SegmentedControl, Select, Stack, Table, Text, TextInput } from '@mantine/core'
import { IconChevronDown, IconChevronRight, IconChevronUp } from '@tabler/icons-react'
import { wording } from '../lib/messages.ts'
import { useDates } from '../lib/prefs.tsx'
import { amount, byName, code, money, sum, type Course } from './shared.ts'

// Not-yet-finalized registrations: tutors (summary rows) → their courses → the registrations, with search and a rate-type filter.
// `fresh` (registrations not in the previous class list) highlights the tutors who gained some with the latest upload.
export default function PreviewTable({ courses, onKind, fresh }: {
  courses: Course[]; onKind: (c: Course, kind: string | null) => void; fresh?: { keys: Set<string>; since: string } | null
}) {
  const { when } = useDates()
  const [query, setQuery] = useState('')
  const [type, setType] = useState('all')
  const [open, setOpen] = useState<string[]>([])
  const [shown, setShown] = useState<string | null>(null)
  if (courses.length === 0) return <Text c="dimmed">Nothing new to claim in this class list.</Text>

  const q = query.trim().toLowerCase()
  const shownCourses = courses.filter((c) => (type === 'all' || c.kind === type) &&
    (!q || [c.instructor, code(c), `${c.subject} ${c.number}`, c.title, c.crn].some((v) => v?.toLowerCase().includes(q))))
  const names = [...new Set(shownCourses.map((c) => c.instructor))].sort(byName)
  const missing = courses.some((c) => c.rate === null)
  const isNew = (c: Course, id: string) => !!fresh?.keys.has(`${c.crn}|${id}`)
  const newIn = (cs: Course[]) => sum(cs, (c) => c.students.filter((s) => isNew(c, s.student_id)).length)
  const tutorsWithNew = new Set(courses.filter((c) => newIn([c]) > 0).map((c) => c.instructor)).size
  return (
    <Stack gap="xs">
      {fresh && tutorsWithNew > 0 && (
        <Text size="sm">
          <Badge color="yellow" variant="light" mr={6}>new</Badge>
          {newIn(courses)} registration{newIn(courses) === 1 ? '' : 's'} for {tutorsWithNew} tutor{tutorsWithNew === 1 ? '' : 's'} appeared since the class list of {when(fresh.since)}: highlighted below.
        </Text>
      )}
      <Group align="end">
        <TextInput flex={1} miw={220} aria-label="Search" placeholder="Search tutor, course, title or CRN" value={query}
          onChange={(e) => setQuery(e.currentTarget.value)} />
        {!courses[0]?.kind.startsWith('completion') && (
          <SegmentedControl value={type} onChange={setType} aria-label="Rate type"
            data={[{ value: 'all', label: 'All' }, { value: 'faculty', label: 'Faculty' }, { value: 'vocational', label: 'Vocational' }]} />
        )}
      </Group>
      {shownCourses.length < courses.length && (
        <Text size="sm" c="dimmed">Showing {shownCourses.length} of {courses.length} courses. Totals, downloads and buttons still cover all of them.</Text>
      )}
      <Table.ScrollContainer minWidth={640}>
        <Table verticalSpacing="sm" highlightOnHover withTableBorder>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Tutor</Table.Th><Table.Th>Courses</Table.Th>
              <Table.Th ta="right">Registrations</Table.Th><Table.Th ta="right">Amount</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {names.map((name) => {
              const mine = shownCourses.filter((c) => c.instructor === name)
              const isOpen = open.includes(name)
              const added = newIn(mine)
              return (
                <Fragment key={name}>
                  <Table.Tr style={{ cursor: 'pointer', boxShadow: added ? 'inset 4px 0 0 var(--mantine-color-yellow-6)' : undefined }}
                    bg={added ? 'var(--mantine-color-yellow-light)' : undefined} aria-expanded={isOpen}
                    onClick={() => setOpen(isOpen ? open.filter((n) => n !== name) : [...open, name])}>
                    <Table.Td>
                      <Group gap="xs" wrap="nowrap">
                        {isOpen ? <IconChevronDown size={16} color="var(--mantine-color-dimmed)" aria-hidden /> : <IconChevronRight size={16} color="var(--mantine-color-dimmed)" aria-hidden />}
                        <Text fw={600} size="sm">{wording(name)}</Text>
                        {added > 0 && <Badge size="xs" color="yellow" variant="filled">+{added} new</Badge>}
                        {mine.some((c) => c.instructor_source === 'brightspace') && (
                          <Badge size="xs" variant="light" color="gray" title="No Course offerings row for this CRN; name taken from the Brightspace course's tutors">from Brightspace</Badge>
                        )}
                      </Group>
                    </Table.Td>
                    <Table.Td><Text size="sm">{mine.map((c) => `${code(c)} (${c.students.length})`).join(', ')}</Text></Table.Td>
                    <Table.Td ta="right">{sum(mine, (c) => c.students.length)}</Table.Td>
                    <Table.Td ta="right" fw={700}>
                      {mine.some((c) => c.rate === null) ? <Badge color="orange" variant="light">Rate not set</Badge> : money(sum(mine, (c) => amount(c)!))}
                    </Table.Td>
                  </Table.Tr>
                  {isOpen && (
                    <Table.Tr>
                      <Table.Td colSpan={4} pl="xl">
                        <Table verticalSpacing={4}>
                          <Table.Tbody>
                            {mine.map((c) => (
                              <Fragment key={c.term + c.crn}>
                                <Table.Tr>
                                  <Table.Td>{code(c)} <Text span size="xs" c="dimmed">CRN {c.crn}</Text></Table.Td>
                                  <Table.Td>
                                    {c.kind.startsWith('completion') ? <Text size="sm" c="dimmed">Completion</Text> : (
                                      <Select size="xs" w={130} value={c.kind} onChange={(k) => onKind(c, k)} allowDeselect={false} aria-label="Rate type"
                                        data={[{ value: 'faculty', label: 'Faculty' }, { value: 'vocational', label: 'Vocational' }]} />
                                    )}
                                  </Table.Td>
                                  <Table.Td>
                                    <Button size="compact-sm" variant="subtle" onClick={() => setShown(shown === c.crn ? null : c.crn)}
                                      aria-expanded={shown === c.crn} rightSection={shown === c.crn ? <IconChevronUp size={14} /> : <IconChevronDown size={14} />}>{c.students.length} registrations</Button>
                                    {newIn([c]) > 0 && <Badge size="xs" color="yellow" variant="light">{newIn([c])} new</Badge>}
                                  </Table.Td>
                                  <Table.Td>{c.rate === null ? <Badge color="orange" variant="light">Not set</Badge> : `× ${money(Number(c.rate))}`}</Table.Td>
                                  <Table.Td ta="right">{amount(c) === null ? '-' : money(amount(c)!)}</Table.Td>
                                </Table.Tr>
                                {shown === c.crn && (
                                  <Table.Tr>
                                    <Table.Td colSpan={5}>
                                      <Text size="sm" c="dimmed">
                                        {c.students.map((st, i) => (
                                          <Fragment key={st.student_id}>{i > 0 && ', '}
                                            {isNew(c, st.student_id) ? <Text span fw={700} c="var(--mantine-color-text)">{st.name} ({st.student_id}) · new</Text> : `${st.name} (${st.student_id})`}
                                          </Fragment>
                                        ))}
                                      </Text>
                                    </Table.Td>
                                  </Table.Tr>
                                )}
                              </Fragment>
                            ))}
                          </Table.Tbody>
                        </Table>
                      </Table.Td>
                    </Table.Tr>
                  )}
                </Fragment>
              )
            })}
            <Table.Tr fw={700}>
              <Table.Td>Total ({new Set(courses.map((c) => c.instructor)).size} tutors)</Table.Td>
              <Table.Td>{courses.length} courses</Table.Td>
              <Table.Td ta="right">{sum(courses, (c) => c.students.length)}</Table.Td>
              <Table.Td ta="right">{missing ? <Badge color="orange" variant="light">Rate not set</Badge> : money(sum(courses, (c) => amount(c)!))}</Table.Td>
            </Table.Tr>
          </Table.Tbody>
        </Table>
      </Table.ScrollContainer>
    </Stack>
  )
}
