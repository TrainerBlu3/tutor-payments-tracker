import { useEffect, useState } from 'react'
import { Badge, Button, Group, Select, Stack, Table, Text, Title } from '@mantine/core'
import { DatePickerInput } from '@mantine/dates'
import { notifications } from '@mantine/notifications'
import { supabase } from '../lib/supabase.ts'
import { useDates } from '../lib/prefs.tsx'

type Course = { org_unit_id: number; name: string; display_name: string | null }
type Snapshot = { id: string; taken_at: string; source: string; snapshot_members: { count: number }[] }
// A day the roster was checked, and the snapshot that matched it then (unchanged rosters aren't saved again).
type Point = { id: string; at: string; snapshot: Snapshot }
type Student = { user_id: number; org_defined_id: string | null; name: string | null; email: string | null; is_active: boolean }
type Row = Student & { isNew: boolean }
type Past = {
  id: string
  created_at: string
  a: { taken_at: string; course_name: string | null }
  b: { taken_at: string }
}

const dayOf = (iso: string) => new Date(iso).toLocaleDateString('en-CA') // local YYYY-MM-DD
const fail = (title: string, e: { message: string }) =>
  notifications.show({ color: 'red', title, message: e.message, autoClose: false })

export default function BrightspaceCompare() {
  const { when, day: dayLabel, time } = useDates()
  const [courses, setCourses] = useState<Course[]>([])
  const [course, setCourse] = useState<string | null>(null)
  const [points, setPoints] = useState<Point[]>([])
  const [dayA, setDayA] = useState<string | null>(null)
  const [dayB, setDayB] = useState<string | null>(null)
  const [pickA, setPickA] = useState<string | null>(null) // a specific snapshot when a day has several
  const [pickB, setPickB] = useState<string | null>(null)
  const [comparison, setComparison] = useState<{ id: string; label: string } | null>(null)
  const [students, setStudents] = useState<Row[]>([])
  const [enrolledAtB, setEnrolledAtB] = useState(0)
  const [past, setPast] = useState<Past[]>([])
  const [busy, setBusy] = useState(false)

  async function loadPast() {
    const { data, error } = await supabase
      .from('comparisons')
      .select('id, created_at, a:snapshots!comparisons_snapshot_a_fkey(taken_at, course_name), b:snapshots!comparisons_snapshot_b_fkey(taken_at)')
      .order('created_at', { ascending: false })
      .limit(20)
    if (error) fail('Could not load past comparisons', error)
    else setPast(data as unknown as Past[])
  }

  useEffect(() => {
    supabase.from('tracked_courses').select('org_unit_id, name, display_name').order('name')
      .then(({ data, error }) => error ? fail('Could not load courses', error) : setCourses(data))
    loadPast()
  }, [])

  useEffect(() => {
    if (!course) return
    supabase.from('snapshot_checks')
      .select('checked_at, snapshot:snapshots!inner(id, taken_at, source, org_unit_id, snapshot_members(count))')
      .eq('snapshot.org_unit_id', Number(course)).order('checked_at', { ascending: false })
      .then(({ data, error }) => {
        if (error) return fail('Could not load snapshots', error)
        // One point per snapshot per day, newest first: repeated checks of an unchanged roster collapse.
        const seen = new Set<string>()
        const pts = (data as unknown as { checked_at: string; snapshot: Snapshot }[]).flatMap(({ checked_at, snapshot }) => {
          const key = dayOf(checked_at) + snapshot.id
          if (seen.has(key)) return []
          seen.add(key)
          return [{ id: snapshot.id, at: checked_at, snapshot }]
        })
        setPoints(pts)
        // Default: the latest check, against the latest check before the roster last changed.
        const before = pts.find((p) => p.id !== pts[0]?.id)
        setDayB(pts[0] ? dayOf(pts[0].at) : null)
        setPickB(pts[0]?.id ?? null)
        setDayA(before ? dayOf(before.at) : null)
        setPickA(before?.id ?? null)
      })
  }, [course])

  // Everyone enrolled at the first scan, then the students new since, plus the second scan's head count.
  async function show(id: string, label: string) {
    const { data: c, error: cError } = await supabase.from('comparisons').select('snapshot_a, snapshot_b').eq('id', id).single()
    if (cError) return fail('Could not load comparison', cError)
    const [baseline, fresh, atB] = await Promise.all([
      supabase.from('snapshot_members').select('user_id, org_defined_id, name, email, is_active')
        .eq('snapshot_id', c.snapshot_a).order('name'),
      supabase.rpc('new_students', { p_comparison: id }),
      supabase.from('snapshot_members').select('*', { count: 'exact', head: true }).eq('snapshot_id', c.snapshot_b),
    ])
    const error = baseline.error ?? fresh.error ?? atB.error
    if (error) return fail('Could not load students', error)
    setStudents([
      ...(baseline.data ?? []).map((s) => ({ ...s, isNew: false })),
      ...((fresh.data ?? []) as Student[]).map((s) => ({ ...s, isNew: true })),
    ])
    setEnrolledAtB(atB.count ?? 0)
    setComparison({ id, label })
  }

  async function compare() {
    setBusy(true)
    const { data, error } = await supabase.from('comparisons').insert({ snapshot_a: snapA!.id, snapshot_b: snapB!.id }).select('id').single()
    setBusy(false)
    if (error) return fail('Could not compare', error)
    const picked = courses.find((c) => String(c.org_unit_id) === course)
    const name = picked?.display_name ?? picked?.name ?? ''
    await show(data.id, `${name}: ${when(snapA!.at)} → ${when(snapB!.at)}`)
    loadPast()
  }

  async function exportCsv() {
    if (!comparison) return
    const { data, error } = await supabase.rpc('export_new_students', { p_comparison: comparison.id })
    if (error) return fail('Export failed', error)
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([data], { type: 'text/csv' }))
    link.download = `new-students-${comparison.id.slice(0, 8)}.csv`
    link.click()
    URL.revokeObjectURL(link.href)
  }

  // Each day maps to its latest point (the list is newest first).
  const byDay = new Map<string, Point>()
  for (const p of points) if (!byDay.has(dayOf(p.at))) byDay.set(dayOf(p.at), p)
  const onDay = (day: string | null) => points.filter((p) => dayOf(p.at) === day)
  const snapA = onDay(dayA).find((p) => p.id === pickA) ?? (dayA ? byDay.get(dayA) : undefined)
  const snapB = onDay(dayB).find((p) => p.id === pickB) ?? (dayB ? byDay.get(dayB) : undefined)
  const timesOn = (day: string | null) => onDay(day).map((p) => ({ value: p.id, label: time(p.at) }))
  const describe = (p?: Point) => p && [
    time(p.at),
    `${p.snapshot.snapshot_members[0]?.count ?? 0} registrations`,
    p.snapshot.source === 'csv' && 'CSV',
    dayOf(p.snapshot.taken_at) !== dayOf(p.at) && `unchanged since ${dayLabel(p.snapshot.taken_at)}`,
  ].filter(Boolean).join(' · ')
  const picker = { w: 220, disabled: !course, excludeDate: (d: string) => !byDay.has(d), placeholder: 'Pick a date' }
  const atA = students.filter((s) => !s.isNew).length
  const added = students.length - atA

  return (
    <Stack mt="xl">
      <Title order={3}>Compare scans</Title>
      <Group align="end">
        <Select label="Course" placeholder="Pick a course" w={260} value={course} onChange={setCourse}
          data={courses.map((c) => ({ value: String(c.org_unit_id), label: c.display_name ?? c.name }))} />
        <Stack gap={4}>
          <DatePickerInput label="First scan" value={dayA} onChange={(d) => { setDayA(d); setPickA(null) }}
            description={describe(snapA) ?? ' '} {...picker} />
          {timesOn(dayA).length > 1 && <Select size="xs" w={220} value={snapA?.id ?? null} onChange={setPickA} data={timesOn(dayA)} />}
        </Stack>
        <Stack gap={4}>
          <DatePickerInput label="Second scan" value={dayB} onChange={(d) => { setDayB(d); setPickB(null) }}
            description={describe(snapB) ?? ' '} {...picker} />
          {timesOn(dayB).length > 1 && <Select size="xs" w={220} value={snapB?.id ?? null} onChange={setPickB} data={timesOn(dayB)} />}
        </Stack>
        <Button onClick={compare} loading={busy} disabled={!snapA || !snapB || snapA.at >= snapB.at || snapA.id === snapB.id}>Compare</Button>
      </Group>
      {snapA && snapB && snapA.id === snapB.id && (
        <Text c="dimmed" size="sm">No roster changes between these dates.</Text>
      )}
      {course && points.length < 2 && (
        <Text c="dimmed" size="sm">This course needs at least two scans. The nightly sync scans every course daily.</Text>
      )}

      {comparison && (
        <Stack gap="xs">
          <Group justify="space-between">
            <Text fw={600}>{comparison.label}</Text>
            <Button variant="default" onClick={exportCsv} disabled={students.length === 0}>Export CSV</Button>
          </Group>
          <Group gap="xs">
            <Badge variant="light" color="gray">Enrolled at first scan: {atA}</Badge>
            <Badge>New since first scan: {added}</Badge>
            <Badge variant="outline">Total: {students.length}</Badge>
            <Badge variant="light" color="gray">Enrolled at second scan: {enrolledAtB}</Badge>
          </Group>
          {students.length === 0 ? <Text c="dimmed">No students in either snapshot.</Text> : <StudentTable rows={students} />}
        </Stack>
      )}

      {past.length > 0 && (
        <>
          <Title order={4} mt="lg">Past comparisons</Title>
          <Table highlightOnHover>
            <Table.Tbody>
              {past.map((p) => {
                const label = `${p.a.course_name ?? ''}: ${when(p.a.taken_at)} → ${when(p.b.taken_at)}`
                return (
                  <Table.Tr key={p.id} style={{ cursor: 'pointer' }} onClick={() => show(p.id, label)}>
                    <Table.Td>{label}</Table.Td>
                    <Table.Td c="dimmed">compared {when(p.created_at)}</Table.Td>
                  </Table.Tr>
                )
              })}
            </Table.Tbody>
          </Table>
        </>
      )}
    </Stack>
  )
}

function StudentTable({ rows }: { rows: Row[] }) {
  return (
    <Table.ScrollContainer minWidth={500}>
      <Table striped>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Student ID</Table.Th>
            <Table.Th>Name</Table.Th>
            <Table.Th>Email</Table.Th>
            <Table.Th>Added</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {rows.map((s) => (
            <Table.Tr key={s.user_id}>
              <Table.Td>{s.org_defined_id}</Table.Td>
              <Table.Td>{s.name}</Table.Td>
              <Table.Td>{s.email}</Table.Td>
              <Table.Td>
                {s.isNew ? <Badge size="sm">New</Badge> : <Text size="sm" c="dimmed">First scan</Text>}
                {!s.is_active && <Badge size="sm" ml={4} color="gray">inactive</Badge>}
              </Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
    </Table.ScrollContainer>
  )
}
