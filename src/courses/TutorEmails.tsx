import { useEffect, useState } from 'react'
import { ActionIcon, Badge, Button, FileInput, Group, Modal, SegmentedControl, Stack, Table, Text, TextInput } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { IconPencil, IconPlus, IconTrash } from '@tabler/icons-react'
import { supabase } from '../lib/supabase.ts'
import { nameKey, parseTutorEmails, tutorFor, type TutorEmail } from '../imports/parseTutorEmails.ts'

const fail = (title: string, e: { message: string }) => notifications.show({ color: 'red', title, message: e.message, autoClose: false })
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/
const ok = (d: { name: string; email: string }) => d.name.trim() !== '' && EMAIL.test(d.email.trim())

// Tutor email addresses (for emailing payment statements): upload the office's list (name + email, .xlsx), then check
// this term's instructors: matched ones show their address (nicknames like Joe/Joseph match), missing ones can be typed in,
// anyone can be added by hand, and any saved entry's name or address can be changed or removed.
// "All saved" lists every stored address, including past terms' tutors.
export default function TutorEmails({ instructors }: { instructors: string[] }) {
  const [opened, setOpened] = useState(false)
  const [list, setList] = useState<TutorEmail[]>([])
  const [typed, setTyped] = useState<Record<string, string>>({})
  const [editing, setEditing] = useState<{ row: string; name: string; email: string } | null>(null)
  const [adding, setAdding] = useState({ name: '', email: '' })
  const [view, setView] = useState<'term' | 'all'>('term')
  const [busy, setBusy] = useState(false)

  async function load() {
    const { data, error } = await supabase.from('instructor_emails').select('name_key, name, email')
    if (error) return fail('Could not load tutor emails', error)
    setList(data)
  }
  useEffect(() => { if (opened) load() }, [opened])

  async function save(rows: TutorEmail[]) {
    setBusy(true)
    const { data, error } = await supabase.rpc('import_instructor_emails', { p_rows: rows })
    setBusy(false)
    if (error) { fail('Could not save', error); return false }
    notifications.show({ color: 'green', title: `${data} email address${data === 1 ? '' : 'es'} saved`, message: '' })
    await load()
    return true
  }

  async function remove(t: TutorEmail, quiet = false) {
    setBusy(true)
    const { error } = await supabase.rpc('remove_instructor_email', { p_name_key: t.name_key })
    setBusy(false)
    if (error) return fail('Could not remove', error)
    if (!quiet) notifications.show({ color: 'green', title: `Removed ${t.name}'s address`, message: t.email })
    await load()
  }

  // A new name is a new key: save under it, then drop the old entry (if that fails, both stay; nothing is lost).
  async function saveEdit(entry: TutorEmail, name: string, email: string) {
    const key = nameKey(name)
    if (!(await save([{ name_key: key, name: name.trim(), email: email.trim() }]))) return
    if (key !== entry.name_key) await remove(entry, true)
    setEditing(null)
  }

  async function add() {
    if (await save([{ name_key: nameKey(adding.name), name: adding.name.trim(), email: adding.email.trim() }])) setAdding({ name: '', email: '' })
  }

  async function upload(file: File | null) {
    if (!file) return
    try {
      const { readSheet } = await import('read-excel-file/browser')
      const { tutors, skipped } = parseTutorEmails(await readSheet(file))
      if (tutors.length === 0) return fail('No addresses found', { message: 'Expected two columns: tutor name and email address.' })
      await save(tutors)
      if (skipped.length) notifications.show({ color: 'orange', title: `${skipped.length} rows skipped (no name or no valid email)`, message: skipped.slice(0, 5).join('; '), autoClose: false })
    } catch (e) {
      fail('Could not read the file', e as Error)
    }
  }

  const termRows = [...instructors].sort().map((name) => ({ name, entry: tutorFor(name, list) }))
  const rows = view === 'term' ? termRows : [...list].sort((a, b) => a.name.localeCompare(b.name)).map((t) => ({ name: t.name, entry: t as TutorEmail | undefined }))
  const missing = termRows.filter((r) => !r.entry).length
  return (
    <>
      <Button variant="default" onClick={() => setOpened(true)}>Tutor emails…</Button>
      <Modal opened={opened} onClose={() => { setOpened(false); setEditing(null) }} title="Tutor email addresses" size="lg">
        <Stack>
          <Text size="sm">
            Used to email payment statements. Upload the office's list (an .xlsx with the tutor's name and email address in two columns);
            addresses are kept from term to term. Type in anyone missing or add someone at the bottom; the pencil changes a name or
            address, the bin removes it.
          </Text>
          <FileInput label="Upload list" placeholder="Tutors with Email Addresses.xlsx" accept=".xlsx" value={null} onChange={upload} disabled={busy} />
          <Group justify="space-between">
            <Text size="sm" fw={600} component="div">
              This term's tutors: {termRows.length - missing} of {termRows.length} have an address {missing > 0 && <Badge color="orange" ml={4}>{missing} missing</Badge>}
            </Text>
            <SegmentedControl size="xs" value={view} onChange={(v) => { setView(v as 'term' | 'all'); setEditing(null) }} aria-label="Which tutors to list"
              data={[{ value: 'term', label: 'This term' }, { value: 'all', label: `All saved (${list.length})` }]} />
          </Group>
          <Table verticalSpacing={4}>
            <Table.Tbody>
              {rows.length === 0 && <Table.Tr><Table.Td colSpan={2}><Text size="sm" c="dimmed">No addresses saved yet.</Text></Table.Td></Table.Tr>}
              {rows.map((r) => {
                const draft = typed[r.name] ?? ''
                if (r.entry && editing?.row === r.name) {
                  const entry = r.entry
                  const newKey = nameKey(editing.name)
                  // This term's tutors who use this entry now but wouldn't under the new name.
                  const lost = newKey === entry.name_key ? [] : instructors.filter((i) => tutorFor(i, list) === entry && !tutorFor(i, [{ name_key: newKey }]))
                  return (
                    <Table.Tr key={r.name}>
                      <Table.Td colSpan={2}>
                        <Group gap="xs" wrap="nowrap" onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setEditing(null) } }}>
                          <TextInput size="xs" w={170} aria-label="Tutor name" value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.currentTarget.value })} />
                          <TextInput size="xs" w={240} aria-label={`Email for ${r.name}`} autoFocus value={editing.email}
                            onChange={(e) => setEditing({ ...editing, email: e.currentTarget.value })} />
                          <Button size="compact-sm" disabled={!ok(editing)} loading={busy} onClick={() => saveEdit(entry, editing.name, editing.email)}>Save</Button>
                          <Button size="compact-sm" variant="default" onClick={() => setEditing(null)}>Cancel</Button>
                        </Group>
                        {newKey !== entry.name_key && editing.name.trim() !== '' && (
                          <Text size="xs" c="var(--app-warning)" mt={4} role="status">
                            {lost.length > 0
                              ? `${lost.join(', ')} will show as missing this term: addresses are matched to tutors by name, and the new name no longer matches the course list.`
                              : 'Addresses are matched to tutors by name. Use the name as it appears on the course list, or that tutor will show as missing.'}
                          </Text>
                        )}
                      </Table.Td>
                    </Table.Tr>
                  )
                }
                return (
                  <Table.Tr key={r.name}>
                    <Table.Td>{r.name}{r.entry && r.entry.name !== r.name && view === 'term' && <Text size="xs" c="dimmed">saved as {r.entry.name}</Text>}</Table.Td>
                    <Table.Td>
                      {r.entry ? (
                        <Group gap="xs" wrap="nowrap" justify="space-between">
                          <Text size="sm">{r.entry.email}</Text>
                          <Group gap={4} wrap="nowrap">
                            <ActionIcon variant="subtle" color="gray" aria-label={`Change name or email for ${r.name}`} disabled={busy}
                              onClick={() => setEditing({ row: r.name, name: r.entry!.name, email: r.entry!.email })}><IconPencil size={16} /></ActionIcon>
                            <ActionIcon variant="subtle" color="red" aria-label={`Remove email for ${r.name}`} disabled={busy}
                              onClick={() => remove(r.entry!)}><IconTrash size={16} /></ActionIcon>
                          </Group>
                        </Group>
                      ) : (
                        <Group gap="xs" wrap="nowrap">
                          <TextInput size="xs" w={240} placeholder="name@example.edu" aria-label={`Email for ${r.name}`}
                            value={draft} onChange={(e) => setTyped({ ...typed, [r.name]: e.currentTarget.value })} />
                          <Button size="compact-sm" disabled={!EMAIL.test(draft.trim())} loading={busy}
                            onClick={() => save([{ name_key: nameKey(r.name), name: r.name, email: draft.trim() }])}>Save</Button>
                        </Group>
                      )}
                    </Table.Td>
                  </Table.Tr>
                )
              })}
              <Table.Tr>
                <Table.Td colSpan={2}>
                  <Group gap="xs" wrap="nowrap">
                    <TextInput size="xs" w={170} placeholder="Tutor name" aria-label="New tutor name" value={adding.name}
                      onChange={(e) => setAdding({ ...adding, name: e.currentTarget.value })} />
                    <TextInput size="xs" w={240} placeholder="name@example.edu" aria-label="New tutor email" value={adding.email}
                      onChange={(e) => setAdding({ ...adding, email: e.currentTarget.value })}
                      onKeyDown={(e) => { if (e.key === 'Enter' && ok(adding)) add() }} />
                    <Button size="compact-sm" leftSection={<IconPlus size={14} />} disabled={!ok(adding)} loading={busy} onClick={add}>Add</Button>
                  </Group>
                </Table.Td>
              </Table.Tr>
            </Table.Tbody>
          </Table>
        </Stack>
      </Modal>
    </>
  )
}
