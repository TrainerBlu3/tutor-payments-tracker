import { useEffect, useState } from 'react'
import { Badge, Button, Drawer, Group, Loader, Stack, Table, Text, TextInput, Title } from '@mantine/core'
import { supabase } from '../lib/supabase.ts'
import { useDates } from '../lib/prefs.tsx'

type Course = { org_unit_id: number; name: string }
type Scan = { snapshot_id: string; taken_at: string; learners: number; added: number; dropped: number; checks: number; last_checked: string }
type Member = { user_id: number; org_defined_id: string | null; name: string | null; email: string | null; is_active: boolean }


// Rundown of one course: latest class list and every change between scans.
// course stays set while the drawer animates closed; only opened flips, so the content never loses its course.
export default function CourseView({ course, opened, onClose }: { course: Course | null; opened: boolean; onClose: () => void }) {
  const { when } = useDates()
  const [scans, setScans] = useState<Scan[] | null>(null)
  const [members, setMembers] = useState<Member[]>([])
  const [filter, setFilter] = useState('')
  const [loadError, setLoadError] = useState<string | null>(null)

  useEffect(() => {
    if (!course) return
    setScans(null)
    setLoadError(null)
    setFilter('')
    supabase.rpc('scan_history', { p_org_unit_id: course.org_unit_id }).then(async ({ data, error }) => {
      if (error) return setLoadError(error.message)
      const latest = (data as Scan[])[0]
      const { data: m } = latest
        ? await supabase.from('snapshot_members').select('user_id, org_defined_id, name, email, is_active')
          .eq('snapshot_id', latest.snapshot_id).order('name')
        : { data: [] }
      setMembers(m ?? [])
      setScans(data)
    })
  }, [course])

  const latest = scans?.[0]

  // Built and logged in the database, like the comparison export.
  async function exportCsv() {
    const { data, error } = await supabase.rpc('export_roster', { p_snapshot_id: latest!.snapshot_id })
    if (error) return setLoadError(error.message)
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([data], { type: 'text/csv' }))
    link.download = `class-list-${course!.org_unit_id}-${latest!.taken_at.slice(0, 10)}.csv`
    link.click()
    URL.revokeObjectURL(link.href)
  }
  const inactive = members.filter((m) => !m.is_active).length
  const q = filter.trim().toLowerCase()
  const shown = q
    ? members.filter((m) => [m.name, m.org_defined_id, m.email].some((v) => v?.toLowerCase().includes(q)))
    : members

  return (
    <Drawer opened={opened && !!course} onClose={onClose} position="right" size="xl" title={<Title order={3}>{course?.name}</Title>}>
      {loadError && <Text c="var(--app-danger)">Could not load scans: {loadError}</Text>}
      {!scans && !loadError && <Loader />}
      {scans && !latest && <Text c="dimmed">No scans yet. Use Refresh now, or wait for tonight's sync.</Text>}
      {latest && (
        <Stack>
          <Group gap="xs">
            <Badge size="lg">{latest.learners} registrations</Badge>
            {inactive > 0 && <Badge size="lg" color="gray">{inactive} inactive</Badge>}
            <Badge size="lg" variant="light" color="gray">{scans!.length} scan{scans!.length === 1 ? '' : 's'} with changes</Badge>
          </Group>
          <Text size="sm" c="dimmed">
            Org unit {course!.org_unit_id} · class list from {when(latest.taken_at)} · last checked {when(latest.last_checked)}
          </Text>

          <Title order={4} mt="md">Scan history</Title>
          <Table striped>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Scanned</Table.Th>
                <Table.Th ta="right">Registrations</Table.Th>
                <Table.Th>Change</Table.Th>
                <Table.Th>Unchanged until</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {scans!.map((s, i) => (
                <Table.Tr key={s.snapshot_id}>
                  <Table.Td>{when(s.taken_at)}</Table.Td>
                  <Table.Td ta="right">{s.learners}</Table.Td>
                  <Table.Td>
                    {i === scans!.length - 1
                      ? <Text size="sm" c="dimmed">first scan</Text>
                      : <Group gap={4}>
                          {s.added > 0 && <Badge size="sm" color="green">+{s.added}</Badge>}
                          {s.dropped > 0 && <Badge size="sm" color="red">−{s.dropped}</Badge>}
                          {s.added === 0 && s.dropped === 0 && <Text size="sm" c="dimmed">details only</Text>}
                        </Group>}
                  </Table.Td>
                  <Table.Td>
                    <Text size="sm">{when(s.last_checked)}</Text>
                    <Text size="xs" c="dimmed">checked {s.checks}×</Text>
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>

          <Group justify="space-between" mt="md">
            <Title order={4}>Current class list</Title>
            <Group gap="xs">
              <TextInput placeholder="Search name, ID or email" value={filter} onChange={(e) => setFilter(e.currentTarget.value)} w={240} />
              <Button variant="light" onClick={exportCsv}>Export CSV</Button>
            </Group>
          </Group>
          <Table.ScrollContainer minWidth={500}>
            <Table striped>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Student ID</Table.Th>
                  <Table.Th>Name</Table.Th>
                  <Table.Th>Email</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {shown.map((m) => (
                  <Table.Tr key={m.user_id}>
                    <Table.Td>{m.org_defined_id}</Table.Td>
                    <Table.Td>
                      {m.name}
                      {!m.is_active && <Badge size="xs" ml={6} color="gray">inactive</Badge>}
                    </Table.Td>
                    <Table.Td>{m.email}</Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </Table.ScrollContainer>
        </Stack>
      )}
    </Drawer>
  )
}
