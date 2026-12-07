import { Fragment, useEffect, useState } from 'react'
import { Accordion, Badge, Button, Card, Group, SegmentedControl, SimpleGrid, Stack, Table, Text, TextInput, Title } from '@mantine/core'
import { PageHeader } from './lib/ui.tsx'
import { IconDownload } from '@tabler/icons-react'
import { notifications } from '@mantine/notifications'
import { supabase } from './lib/supabase.ts'
import { useDates } from './lib/prefs.tsx'
import { TermSelect } from './lib/terms.tsx'
import { wording } from './lib/messages.ts'
import { CHANGE, ChangesPerUpload, RegistrationsLine, TopCourses } from './StatisticsCharts.tsx'

// What happened after the base list, from the uploaded class lists (term_statistics in the database): which courses
// lost the most registrations, which had drop-then-re-register students, which had late registrations, and every
// change upload by upload.
type CourseStat = { crn: string; course: string; tutor: string | null; at_start: number; now: number; completed: number; drops: number; reregistered: number; late: number }
type Event = { as_of: string; crn: string; course: string; student_id: string; name: string; change: 'added' | 'dropped' | 're-registered' }
type Stats = { since: string | null; from_base: boolean; uploads: number; courses: CourseStat[]; events: Event[] }

type View = 'table' | 'charts' | 'registrations'
const SORTS = { drops: 'Most drops', reregistered: 'Most re-registrations', late: 'Most late registrations', change: 'Biggest change' } as const
type Sort = keyof typeof SORTS

export default function Statistics() {
  const { day } = useDates()
  const [term, setTerm] = useState<string | null>(null)
  const [stats, setStats] = useState<Stats | null>(null)
  const [sort, setSort] = useState<Sort>('drops')
  const [query, setQuery] = useState('')
  const [view, setView] = useState<View>('table')
  const [totals, setTotals] = useState<{ as_of: string; enrolments: number }[]>([]) // registrations per upload, for the line chart

  useEffect(() => {
    if (!term) return
    setStats(null)
    supabase.rpc('term_statistics', { p_term: term }).then(({ data, error }) => {
      if (error) return notifications.show({ color: 'red', title: 'Could not load statistics', message: error.message })
      setStats(data)
    })
    supabase.rpc('term_class_lists', { p_term: term }).then(({ data }) => setTotals(data ?? []))
  }, [term])

  const courses = [...(stats?.courses ?? [])].sort((a, b) =>
    (sort === 'change' ? Math.abs(b.now - b.at_start) - Math.abs(a.now - a.at_start) : b[sort] - a[sort]) || a.course.localeCompare(b.course))
  const total = (k: keyof CourseStat) => (stats?.courses ?? []).reduce((s, c) => s + Number(c[k]), 0)
  const max = Math.max(1, ...courses.map((c) => (sort === 'change' ? Math.abs(c.now - c.at_start) : c[sort])))
  const q = query.trim().toLowerCase()
  const events = (stats?.events ?? []).filter((e) => !q || [e.course, e.name, e.student_id, e.change].some((v) => v.toLowerCase().includes(q)))
  const uploads = [...new Set(events.map((e) => e.as_of))]
  // Charts: one point per upload from the start (a graded and an ungraded copy of the same time count once), and the
  // changes each upload brought.
  const since = stats?.since ? Date.parse(stats.since) : 0
  const line = [...new Map(totals.filter((u) => Date.parse(u.as_of) >= since).map((u) => [u.as_of, { as_of: u.as_of, total: u.enrolments }])).values()]
    .sort((a, b) => a.as_of.localeCompare(b.as_of))
  const perUpload = [...new Set((stats?.events ?? []).map((e) => e.as_of))].sort().map((as_of) => ({ as_of, counts: {
    added: (stats?.events ?? []).filter((e) => e.as_of === as_of && e.change === 'added').length,
    dropped: (stats?.events ?? []).filter((e) => e.as_of === as_of && e.change === 'dropped').length,
    're-registered': (stats?.events ?? []).filter((e) => e.as_of === as_of && e.change === 're-registered').length } }))

  return (
    <Stack mt="xl">
      <PageHeader title="Statistics" help="Drops, re-registrations and late registrations per course, from the uploaded class lists."
        description={stats?.since ? `Since the ${stats.from_base ? 'base list' : 'first upload'} (class list of ${day(stats.since)}), ${stats.uploads} class list${stats.uploads === 1 ? '' : 's'}` : undefined}>
          {!!stats?.uploads && <SegmentedControl data-guide="stats-view" value={view} onChange={(v) => setView(v as View)} aria-label="Show as"
            data={[{ value: 'table', label: 'Table' }, { value: 'charts', label: 'Charts' }, { value: 'registrations', label: 'Registrations' }]} />}
          <TermSelect value={term} onChange={setTerm} />
      </PageHeader>

      {(!term || stats?.uploads === 0) && <Text c="dimmed">No class lists yet. Upload one on the Payments tab.</Text>}
      {stats && stats.uploads === 1 && <Text c="dimmed">Upload at least one more class list after the {stats.from_base ? 'base list' : 'first one'} to see changes.</Text>}

      {stats && stats.uploads > 0 && (
        <>
          <SimpleGrid data-guide="stats-tiles" cols={{ base: 2, sm: 5 }}>
            <Stat label={stats.from_base ? 'At the base list' : 'At the start'} value={total('at_start')} />
            <Stat label="Now" value={total('now')} hint={`${total('now') - total('at_start') >= 0 ? '+' : ''}${total('now') - total('at_start')}`} />
            <Stat label="Drops" value={total('drops')} colour={CHANGE.dropped} />
            <Stat label="Re-registered" value={total('reregistered')} colour={CHANGE['re-registered']} hint="dropped, then came back" />
            <Stat label="Late registrations" value={total('late')} colour={CHANGE.added} hint="not on the starting list" />
          </SimpleGrid>

          {view === 'registrations' && <RegistrationsByCourse courses={stats.courses} term={term!} />}

          {view === 'charts' && (
            <Stack>
              <Group justify="end">
                <SegmentedControl size="xs" value={sort} onChange={(v) => setSort(v as Sort)} aria-label="Top courses by"
                  data={Object.entries(SORTS).map(([value, label]) => ({ value, label }))} />
              </Group>
              <TopCourses measure={SORTS[sort]} rows={courses.map((c) => ({ course: c.course, tutor: c.tutor ? wording(c.tutor) : null, value: sort === 'change' ? Math.abs(c.now - c.at_start) : c[sort] }))} />
              <RegistrationsLine points={line} />
              <ChangesPerUpload uploads={perUpload} />
            </Stack>
          )}

          {view === 'table' && <>
          <Card withBorder data-guide="stats-table">
            <Stack gap="sm">
              <Group justify="space-between" wrap="wrap">
                <Title order={4}>By course</Title>
                <SegmentedControl size="xs" value={sort} onChange={(v) => setSort(v as Sort)} aria-label="Sort courses by"
                  data={Object.entries(SORTS).map(([value, label]) => ({ value, label }))} />
              </Group>
              <Table.ScrollContainer minWidth={760} maxHeight="70vh">
                <Table striped highlightOnHover stickyHeader>
                  <Table.Thead>
                    <Table.Tr>
                      <Table.Th>Course</Table.Th><Table.Th>Tutor</Table.Th><Table.Th ta="right">Start</Table.Th><Table.Th ta="right">Now</Table.Th>
                      <Table.Th ta="right">Drops</Table.Th><Table.Th ta="right">Re-registered</Table.Th><Table.Th ta="right">Late</Table.Th>
                      <Table.Th ta="right">Completed</Table.Th><Table.Th w={140}>{SORTS[sort]}</Table.Th>
                    </Table.Tr>
                  </Table.Thead>
                  <Table.Tbody>
                    {courses.map((c) => {
                      const v = sort === 'change' ? Math.abs(c.now - c.at_start) : c[sort]
                      return (
                        <Table.Tr key={c.crn}>
                          <Table.Td><Text size="sm" fw={600}>{c.course}</Text><Text size="xs" c="dimmed">CRN {c.crn}</Text></Table.Td>
                          <Table.Td><Text size="sm">{c.tutor ? wording(c.tutor) : '-'}</Text></Table.Td>
                          <Table.Td ta="right">{c.at_start}</Table.Td>
                          <Table.Td ta="right">{c.now} {c.now !== c.at_start && <Text span size="xs" c={c.now > c.at_start ? 'teal' : 'red'}>({c.now > c.at_start ? '+' : ''}{c.now - c.at_start})</Text>}</Table.Td>
                          <Table.Td ta="right" c={c.drops ? undefined : 'dimmed'} fw={c.drops ? 600 : undefined}>{c.drops}</Table.Td>
                          <Table.Td ta="right" c={c.reregistered ? undefined : 'dimmed'} fw={c.reregistered ? 600 : undefined}>{c.reregistered}</Table.Td>
                          <Table.Td ta="right" c={c.late ? undefined : 'dimmed'} fw={c.late ? 600 : undefined}>{c.late}</Table.Td>
                          <Table.Td ta="right">{c.completed}</Table.Td>
                          <Table.Td>
                            <div style={{ height: 8, borderRadius: 4, background: 'var(--mantine-color-default-border)' }} aria-hidden>
                              <div style={{ width: `${(v / max) * 100}%`, height: 8, borderRadius: 4, background: 'var(--mantine-primary-color-filled)' }} />
                            </div>
                          </Table.Td>
                        </Table.Tr>
                      )
                    })}
                  </Table.Tbody>
                </Table>
              </Table.ScrollContainer>
            </Stack>
          </Card>

          <Card withBorder>
            <Stack gap="sm">
              <Group justify="space-between" wrap="wrap">
                <div>
                  <Title order={4}>Activity {stats.from_base ? 'after the base list' : 'since the first upload'}</Title>
                </div>
                <TextInput w={260} placeholder="Course, student, ID or change" value={query} onChange={(e) => setQuery(e.currentTarget.value)} aria-label="Search activity" />
              </Group>
              {uploads.length === 0 && <Text size="sm" c="dimmed">No changes{q ? ' match' : ' yet'}.</Text>}
              <Accordion variant="separated" multiple defaultValue={uploads.slice(0, 1)}>
                {uploads.map((at) => {
                  const mine = events.filter((e) => e.as_of === at)
                  const count = (k: Event['change']) => mine.filter((e) => e.change === k).length
                  return (
                    <Accordion.Item key={at} value={at}>
                      <Accordion.Control>
                        <Group gap="xs">
                          <Text fw={600} size="sm">Class list of {day(at)}</Text>
                          {(['added', 'dropped', 're-registered'] as const).map((k) => count(k) > 0 && (
                            <Badge key={k} size="sm" variant="light" color={CHANGE[k]}>{count(k)} {k}</Badge>
                          ))}
                        </Group>
                      </Accordion.Control>
                      <Accordion.Panel>
                        <Table verticalSpacing={4}>
                          <Table.Tbody>
                            {mine.map((e, i) => (
                              <Fragment key={i}>
                                <Table.Tr>
                                  <Table.Td w={150}><Text size="sm" fw={600}>{e.course}</Text></Table.Td>
                                  <Table.Td><Text size="sm">{e.name} <Text span size="xs" c="dimmed">{e.student_id}</Text></Text></Table.Td>
                                  <Table.Td ta="right"><Badge size="sm" variant="light" color={CHANGE[e.change]}>{e.change}</Badge></Table.Td>
                                </Table.Tr>
                              </Fragment>
                            ))}
                          </Table.Tbody>
                        </Table>
                      </Accordion.Panel>
                    </Accordion.Item>
                  )
                })}
              </Accordion>
            </Stack>
          </Card>
          </>}
        </>
      )}
    </Stack>
  )
}

function Stat({ label, value, hint, colour }: { label: string; value: number; hint?: string; colour?: string }) {
  return (
    <Card withBorder padding="sm">
      <Group gap={6} wrap="nowrap">
        {colour && <span aria-hidden style={{ width: 10, height: 10, borderRadius: 2, background: colour, flex: 'none' }} />}
        <Text size="xs" c="dimmed" tt="uppercase" fw={600}>{label}</Text>
      </Group>
      <Text size="xl" fw={700}>{value}</Text>
      {hint && <Text size="xs" c="dimmed">{hint}</Text>}
    </Card>
  )
}

// Registrations by course: just the course and how many are registered in the latest class list, with the total, and
// an Excel download of the same.
function RegistrationsByCourse({ courses, term }: { courses: CourseStat[]; term: string }) {
  const rows = [...courses].sort((a, b) => a.course.localeCompare(b.course))
  const total = rows.reduce((s, c) => s + c.now, 0)
  async function download() {
    const { default: writeXlsxFile } = await import('write-excel-file/browser')
    const head = (value: string, align: 'left' | 'right' = 'left') => ({ value, fontWeight: 'bold', align, bottomBorderStyle: 'medium' })
    await writeXlsxFile([
      [{ value: `Registrations by course · ${term}`, fontWeight: 'bold', fontSize: 12 }],
      [],
      [head('COURSE'), head('REGISTRATIONS', 'right')],
      ...rows.map((c) => [{ value: c.course }, { value: c.now, type: Number }]),
      [{ value: 'TOTAL', fontWeight: 'bold', topBorderStyle: 'double' }, { value: `SUM(B4:B${rows.length + 3})`, type: 'Formula', fontWeight: 'bold', topBorderStyle: 'double' }],
    ] as never, { columns: [{ width: 22 }, { width: 16 }], fontFamily: 'Calibri', fontSize: 11 } as never).toFile(`registrations-by-course-${term}.xlsx`)
  }
  return (
    <Card withBorder maw={520}>
      <Stack gap="sm">
        <Group justify="space-between">
          <div>
            <Title order={4}>Registrations by course</Title>
            <Text size="sm" c="dimmed">Registered in the latest class list.</Text>
          </div>
          <Button variant="default" leftSection={<IconDownload size={16} />} onClick={download}>Download Excel</Button>
        </Group>
        <Table striped verticalSpacing={4}>
          <Table.Thead><Table.Tr><Table.Th>Course</Table.Th><Table.Th ta="right">Registrations</Table.Th></Table.Tr></Table.Thead>
          <Table.Tbody>
            {rows.map((c) => <Table.Tr key={c.crn}><Table.Td>{c.course}</Table.Td><Table.Td ta="right">{c.now}</Table.Td></Table.Tr>)}
          </Table.Tbody>
          <Table.Tfoot><Table.Tr fw={700}><Table.Td>Total ({rows.length} courses)</Table.Td><Table.Td ta="right">{total}</Table.Td></Table.Tr></Table.Tfoot>
        </Table>
      </Stack>
    </Card>
  )
}
