import { useEffect, useState } from 'react'
import Papa from 'papaparse'
import { Badge, Button, Group, SegmentedControl, Select, Stack, Table, Text, TextInput } from '@mantine/core'
import { PageHeader } from '../lib/ui.tsx'
import { notifications } from '@mantine/notifications'
import { supabase } from '../lib/supabase.ts'
import { useDates } from '../lib/prefs.tsx'
import { TermSelect } from '../lib/terms.tsx'
import BrightspaceCompare from './BrightspaceCompare.tsx'

// Two Banner class lists side by side: who was added, who dropped, who newly has a grade above 0. Read-only; pay is
// unaffected. The older Brightspace scan comparison stays as a second mode.
type List = { id: string; as_of: string; has_grades: boolean; enrolments: number }
type Change = { crn: string; course: string; instructor: string; student_id: string; name: string; change: 'added' | 'dropped' | 'completed' }
const COLOR = { added: 'green', dropped: 'orange', completed: 'blue' } as const
const LABEL = { added: 'Added', dropped: 'Dropped', completed: 'Newly completed' } as const

export default function Compare() {
  const [mode, setMode] = useState('banner')
  const [hasLists, setHasLists] = useState(false) // no class lists yet: nothing to choose between
  return (
    <Stack mt="xl">
      <PageHeader title="Compare" help="What changed between two class lists: added, dropped and newly completed. This never changes pay.">
        {hasLists && <SegmentedControl data-guide="compare-mode" value={mode} onChange={setMode}
          data={[{ value: 'banner', label: 'Class lists (Banner)' }, { value: 'brightspace', label: 'Brightspace scans' }]} />}
      </PageHeader>
      {mode === 'banner' ? <CompareLists onTerm={() => setHasLists(true)} /> : <BrightspaceCompare />}
    </Stack>
  )
}

function CompareLists({ onTerm }: { onTerm: () => void }) {
  const { when } = useDates()
  const [term, setTerm] = useState<string | null>(null)
  const [lists, setLists] = useState<List[]>([])
  const [a, setA] = useState<string | null>(null)
  const [b, setB] = useState<string | null>(null)
  const [changes, setChanges] = useState<Change[] | null>(null)
  const [query, setQuery] = useState('')
  const [kind, setKind] = useState('all')

  useEffect(() => {
    if (!term) return
    supabase.rpc('term_class_lists', { p_term: term }).then(({ data, error }) => {
      if (error) return notifications.show({ color: 'red', title: 'Could not load class lists', message: error.message })
      const l = data as List[]
      setLists(l)
      setB(l[0]?.id ?? null) // newest
      setA(l[1]?.id ?? null) // the one before it
    })
  }, [term])

  const listA = lists.find((l) => l.id === a)
  const listB = lists.find((l) => l.id === b)
  const ordered = listA && listB && (listA.as_of < listB.as_of || (listA.as_of === listB.as_of && !listA.has_grades && listB.has_grades))

  useEffect(() => {
    setChanges(null)
    if (!ordered) return
    supabase.rpc('compare_class_lists', { p_a: a, p_b: b, p_term: term }).then(({ data, error }) => {
      if (error) return notifications.show({ color: 'red', title: 'Could not compare', message: error.message })
      setChanges(data)
    })
  }, [a, b, ordered])

  const label = (l: List) => `${when(l.as_of)} · ${l.enrolments} enrolments${l.has_grades ? ' · grades' : ''}`
  const q = query.trim().toLowerCase()
  const shown = (changes ?? []).filter((c) => (kind === 'all' || c.change === kind) &&
    (!q || [c.course, c.instructor, c.name, c.student_id, c.crn].some((v) => v?.toLowerCase().includes(q))))
  const count = (k: Change['change']) => (changes ?? []).filter((c) => c.change === k).length

  function exportCsv() {
    const csv = Papa.unparse(shown.map((c) => ({ Course: c.course, CRN: c.crn, Tutor: c.instructor, 'Student ID': c.student_id, Name: c.name, Change: LABEL[c.change] })))
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }))
    link.download = `class-list-changes-${term}.csv`
    link.click()
    URL.revokeObjectURL(link.href)
  }

  return (
    <Stack>
      <Group align="end" data-guide="compare-lists">
        <TermSelect value={term} onChange={(t) => { setTerm(t); onTerm() }} />
        {lists.length > 1 && <Select label="Earlier class list" w={320} value={a} onChange={setA} data={lists.map((l) => ({ value: l.id, label: label(l) }))} />}
        {lists.length > 1 && <Select label="Later class list" w={320} value={b} onChange={setB} data={lists.map((l) => ({ value: l.id, label: label(l) }))} />}
      </Group>
      {!term && <Text c="dimmed">No class lists yet. Upload one on the Payments tab.</Text>}
      {term && lists.length < 2 && <Text c="dimmed">This term needs at least two uploaded class lists to compare.</Text>}
      {listA && listB && !ordered && <Text c="var(--app-warning)" size="sm">Pick an earlier class list on the left and a later one on the right.</Text>}
      {listA && listB && ordered && !listB.has_grades && (
        <Text size="sm" c="dimmed">The later list has no grades, so completions aren't compared.</Text>
      )}

      {changes && (
        <>
          <Group gap="xs" data-guide="compare-results">
            <Badge size="lg" color="green" variant="light">{count('added')} added</Badge>
            <Badge size="lg" color="orange" variant="light">{count('dropped')} dropped</Badge>
            {listB?.has_grades && <Badge size="lg" color="blue" variant="light">{count('completed')} newly completed</Badge>}
            <Text size="sm" c="dimmed">in {new Set(changes.map((c) => c.crn)).size} courses</Text>
          </Group>
          {changes.length === 0 ? <Text c="dimmed">No changes between these two class lists.</Text> : (
            <>
              <Group align="end" data-guide="compare-filter">
                <TextInput flex={1} miw={220} aria-label="Search" placeholder="Search course, tutor, student or ID" value={query} onChange={(e) => setQuery(e.currentTarget.value)} />
                <SegmentedControl value={kind} onChange={setKind} aria-label="Change type"
                  data={[{ value: 'all', label: 'All' }, { value: 'added', label: 'Added' }, { value: 'dropped', label: 'Dropped' }, { value: 'completed', label: 'Completed' }]} />
                <Button variant="default" onClick={exportCsv} disabled={shown.length === 0}>Export CSV</Button>
              </Group>
              <Table.ScrollContainer minWidth={700} maxHeight="70vh">
                <Table striped highlightOnHover stickyHeader>
                  <Table.Thead>
                    <Table.Tr><Table.Th>Course</Table.Th><Table.Th>Tutor</Table.Th><Table.Th>Student</Table.Th><Table.Th>Student ID</Table.Th><Table.Th>Change</Table.Th></Table.Tr>
                  </Table.Thead>
                  <Table.Tbody>
                    {shown.map((c) => (
                      <Table.Tr key={c.crn + c.student_id + c.change}>
                        <Table.Td>{c.course} <Text span size="xs" c="dimmed">CRN {c.crn}</Text></Table.Td>
                        <Table.Td>{c.instructor}</Table.Td>
                        <Table.Td>{c.name}</Table.Td>
                        <Table.Td>{c.student_id}</Table.Td>
                        <Table.Td><Badge size="sm" variant="light" color={COLOR[c.change]}>{LABEL[c.change]}</Badge></Table.Td>
                      </Table.Tr>
                    ))}
                  </Table.Tbody>
                </Table>
              </Table.ScrollContainer>
            </>
          )}
        </>
      )}
    </Stack>
  )
}
