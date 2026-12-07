import { useEffect, useState } from 'react'
import { ActionIcon, Anchor, Button, Group, Switch, Table, Text, TextInput, Textarea, Title } from '@mantine/core'
import { IconPencil } from '@tabler/icons-react'
import { notifications } from '@mantine/notifications'
import { supabase } from '../lib/supabase.ts'
import { parseCourses } from '../imports/parseCourses.ts'
import { useDates } from '../lib/prefs.tsx'
import CourseView from './CourseView.tsx'

type Access = { org_unit_id: number; name: string; code: string | null; access: 'ok' | number; learners_first_page: number | null }

type Course = {
  org_unit_id: number
  name: string // from Brightspace, refreshed on every sync
  display_name: string | null // set in the app; wins over name when present
  active: boolean
  last_synced_at: string | null
  last_error: string | null
}

const label = (c: Course) => c.display_name ?? c.name

const fail = (title: string, message: string) => notifications.show({ color: 'red', title, message, autoClose: false })

export default function BrightspaceCourses() {
  const { when } = useDates()
  const [courses, setCourses] = useState<Course[]>([])
  const [busy, setBusy] = useState<number | null>(null)
  const [paste, setPaste] = useState('')
  const [adding, setAdding] = useState(false)
  const [resolving, setResolving] = useState(false)
  const [preview, setPreview] = useState<{ org_unit_id: number; name: string }[] | null>(null)
  const [lookupFailed, setLookupFailed] = useState(false)
  const [showArchived, setShowArchived] = useState(false)
  const [viewing, setViewing] = useState<Course | null>(null)
  const [viewOpen, setViewOpen] = useState(false)
  const [renaming, setRenaming] = useState<number | null>(null)
  const [draft, setDraft] = useState('')

  async function load() {
    const { data, error } = await supabase.from('tracked_courses').select('*').order('name')
    if (error) fail('Could not load courses', error.message)
    else setCourses(data)
  }

  useEffect(() => { load() }, [])

  // Preview step: fill in missing names from Brightspace before the user confirms the add.
  async function resolve() {
    const parsed = parseCourses(paste)
    if (parsed.length === 0) return fail('No courses found', 'Paste one course URL or ID per line.')
    setResolving(true)
    const needLookup = parsed.filter((c) => !c.name).map((c) => c.org_unit_id)
    // Batches of 50, the function's per-request cap. A failed batch leaves those names blank to fill in by hand.
    const names: Record<number, string | null> = {}
    let failed = false
    for (let i = 0; i < needLookup.length; i += 50) {
      const { data, error } = await supabase.functions.invoke('lookup-course-names', { body: { org_unit_ids: needLookup.slice(i, i + 50) } })
      if (error) failed = true
      else Object.assign(names, data.names)
    }
    setLookupFailed(failed)
    setResolving(false)
    setPreview(parsed.map((c) => ({ ...c, name: c.name || names[c.org_unit_id] || '' })))
  }

  async function confirmAdd() {
    if (!preview) return
    setAdding(true)
    const { data, error } = await supabase.rpc('track_courses', { p_courses: preview })
    setAdding(false)
    if (error) return fail('Could not add courses', error.message)
    const skipped = preview.length - data
    notifications.show({
      color: 'grape',
      title: `Added ${data} course${data === 1 ? '' : 's'}`,
      message: skipped ? `${skipped} already tracked.` : 'They sync tonight, or use Refresh now.',
    })
    setPaste('')
    setPreview(null)
    load()
  }

  async function setActive(c: Course, active: boolean) {
    const { error } = await supabase.rpc('set_course_active', { p_org_unit_id: c.org_unit_id, p_active: active })
    if (error) fail('Could not update course', error.message)
    load()
  }

  async function rename(c: Course) {
    setRenaming(null)
    if (draft.trim() === label(c)) return
    const { error } = await supabase.rpc('rename_course', { p_org_unit_id: c.org_unit_id, p_name: draft })
    if (error) fail('Could not rename course', error.message)
    load()
  }

  // Only offered for never-synced courses; the database refuses any course with snapshots.
  async function remove(c: Course) {
    if (!window.confirm(`Remove ${label(c)} (${c.org_unit_id})? It has never synced, so no history is lost.`)) return
    const { error } = await supabase.rpc('remove_course', { p_org_unit_id: c.org_unit_id })
    if (error) fail('Could not remove course', error.message)
    load()
  }

  async function refresh(c: Course) {
    setBusy(c.org_unit_id)
    const { data, error } = await supabase.functions.invoke('sync-next', { body: { org_unit_id: c.org_unit_id } })
    setBusy(null)
    if (error) {
      const detail = await error.context?.json?.().catch(() => null)
      fail(`Refresh failed: ${label(c)}`, detail?.error ?? error.message)
    } else {
      notifications.show(data.changed
        ? { color: 'grape', title: 'Scan saved', message: `${label(c)}: ${data.learners} registrations` }
        : { color: 'gray', title: 'No changes', message: `${label(c)}: same ${data.learners} registrations as the last scan` })
    }
    load()
  }

  const shown = courses.filter((c) => c.active || showArchived)
  const archived = courses.length - courses.filter((c) => c.active).length

  return (
    <>
      <AccessCheck />
      <Title order={3} mt="xl" mb="sm">Add courses</Title>
      {!preview ? (
        <>
          <Textarea
            placeholder={'One per line: course URL or ID, optionally followed by a name\nhttps://example.brightspace.com/d2l/home/15296 COSC 111'}
            autosize minRows={3} value={paste} onChange={(e) => setPaste(e.currentTarget.value)}
          />
          <Group mt="xs">
            <Button onClick={resolve} loading={resolving} disabled={!paste.trim()}>Add</Button>
            {paste.trim() && <Text size="sm" c="dimmed">{parseCourses(paste).length} course(s) found</Text>}
          </Group>
        </>
      ) : (
        <>
          <Text size="sm" c="dimmed" mb="xs">Names come from Brightspace when available. Edit any before confirming.</Text>
          {lookupFailed && <Text size="sm" c="var(--app-warning)" mb="xs">Couldn't fetch some names from Brightspace. Type them in, or leave blank and they fill in on the first sync.</Text>}
          {preview.map((c, i) => (
            <Group key={c.org_unit_id} mb="xs" wrap="nowrap">
              <Text size="sm" c="dimmed" w={90}>{c.org_unit_id}</Text>
              <TextInput flex={1} placeholder={`Course ${c.org_unit_id}`} value={c.name}
                onChange={(e) => setPreview(preview.map((p, j) => (j === i ? { ...p, name: e.currentTarget.value } : p)))} />
            </Group>
          ))}
          <Group mt="xs">
            <Button onClick={confirmAdd} loading={adding}>Confirm add</Button>
            <Button variant="subtle" color="gray" onClick={() => setPreview(null)}>Cancel</Button>
          </Group>
        </>
      )}

      <Group justify="space-between" mt="xl" mb="sm">
        <Title order={3}>Courses</Title>
        {archived > 0 && (
          <Switch label={`Show archived (${archived})`} checked={showArchived} onChange={(e) => setShowArchived(e.currentTarget.checked)} />
        )}
      </Group>
      {shown.length === 0 && <Text c="dimmed">No tracked courses yet.</Text>}
      {shown.length > 0 && (
        <Table.ScrollContainer minWidth={700}>
          <Table striped>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Course</Table.Th>
                <Table.Th>Org unit</Table.Th>
                <Table.Th>Last synced</Table.Th>
                <Table.Th />
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {shown.map((c) => (
                <Table.Tr key={c.org_unit_id} opacity={c.active ? 1 : 0.55}>
                  <Table.Td>
                    {renaming === c.org_unit_id ? (
                      <TextInput size="xs" autoFocus value={draft} placeholder={c.name}
                        description="Empty uses the Brightspace name"
                        onChange={(e) => setDraft(e.currentTarget.value)}
                        onBlur={() => rename(c)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') rename(c)
                          if (e.key === 'Escape') setRenaming(null)
                        }} />
                    ) : (
                      <Group gap={4} wrap="nowrap">
                        <Anchor component="button" onClick={() => { setViewing({ ...c, name: label(c) }); setViewOpen(true) }}>{label(c)}</Anchor>
                        <ActionIcon variant="subtle" color="gray" size="sm" aria-label={`Rename ${label(c)}`}
                          onClick={() => { setDraft(label(c)); setRenaming(c.org_unit_id) }}><IconPencil size={14} /></ActionIcon>
                      </Group>
                    )}
                    {!c.active && <Text span size="xs" c="dimmed"> (archived)</Text>}
                    {c.last_error && <Text c="var(--app-danger)" size="xs">{c.last_error}</Text>}
                  </Table.Td>
                  <Table.Td>{c.org_unit_id}</Table.Td>
                  <Table.Td>{c.last_synced_at ? when(c.last_synced_at) : 'Never'}</Table.Td>
                  <Table.Td>
                    <Group gap="xs" wrap="nowrap" justify="flex-end">
                      {c.active && (
                        <Button size="xs" variant="default" loading={busy === c.org_unit_id} onClick={() => refresh(c)}>
                          Refresh now
                        </Button>
                      )}
                      <Button size="xs" variant="subtle" color="gray" onClick={() => setActive(c, !c.active)}>
                        {c.active ? 'Archive' : 'Restore'}
                      </Button>
                      {!c.last_synced_at && (
                        <Button size="xs" variant="subtle" color="red" onClick={() => remove(c)}>Remove</Button>
                      )}
                    </Group>
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </Table.ScrollContainer>
      )}
      <CourseView course={viewing} opened={viewOpen} onClose={() => setViewOpen(false)} />
    </>
  )
}

// Which Brightspace courses can the service user read? Searches courses by name and tries each class list
// (brightspace-access function). "Readable" courses can be synced; "No access" needs Org Unit Access from the admin.
function AccessCheck() {
  const [name, setName] = useState('EA-')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ found: number; courses: Access[] } | null>(null)

  async function check() {
    setBusy(true)
    // A list of numbers (org unit ids, e.g. from Brightspace's admin pages or course links) is checked directly.
    const ids = name.match(/\d{3,}/g)?.map(Number) ?? []
    const { data, error } = await supabase.functions.invoke('brightspace-access', { body: ids.length > 1 || /^\s*\d+\s*$/.test(name) ? { ids } : { name, limit: 150 } })
    setBusy(false)
    if (error) {
      const detail = await error.context?.json?.().catch(() => null)
      return fail('Access check failed', detail?.error ?? error.message)
    }
    setResult(data)
  }

  const ok = result?.courses.filter((c) => c.access === 'ok') ?? []
  const denied = result?.courses.filter((c) => c.access !== 'ok') ?? []
  return (
    <>
      <Title order={3} mt="xl" mb="sm">Check Brightspace access</Title>
      <Text size="sm" c="dimmed" mb="xs">Search Brightspace courses by name and see which ones the tracker's service user can read.</Text>
      <Group align="end">
        <Textarea label="Course name contains, or course IDs / links (one per line)" w={360} autosize minRows={1} maxRows={6} value={name}
          onChange={(e) => setName(e.currentTarget.value)} placeholder="EA-   or   22797, 15433, https://…/d2l/home/12345" />
        <Button onClick={check} loading={busy} disabled={!name.trim()}>Check</Button>
      </Group>
      {result && (
        <>
          <Text size="sm" mt="sm" fw={600}>
            {result.found} courses found · {ok.length} readable · {denied.length} no access{result.found > result.courses.length ? ` (first ${result.courses.length} checked)` : ''}
          </Text>
          <Table striped mt="xs">
            <Table.Thead><Table.Tr><Table.Th>Course</Table.Th><Table.Th>Org unit</Table.Th><Table.Th>Access</Table.Th><Table.Th ta="right">Registrations</Table.Th></Table.Tr></Table.Thead>
            <Table.Tbody>
              {[...ok, ...denied].map((c) => (
                <Table.Tr key={c.org_unit_id}>
                  <Table.Td>{c.name || <Text span size="sm" c="dimmed">(name not visible)</Text>}</Table.Td>
                  <Table.Td>{c.org_unit_id}</Table.Td>
                  <Table.Td><Text size="sm" c={c.access === 'ok' ? 'green' : 'red'}>{c.access === 'ok' ? 'Readable' : `No access (${c.access})`}</Text></Table.Td>
                  <Table.Td ta="right">{c.learners_first_page ?? '-'}</Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </>
      )}
    </>
  )
}
