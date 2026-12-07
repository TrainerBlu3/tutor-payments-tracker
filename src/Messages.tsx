import { useEffect, useState } from 'react'
import { ActionIcon, Badge, Button, Drawer, Group, Indicator, Stack, Text, Tooltip } from '@mantine/core'
import { IconBell } from '@tabler/icons-react'
import { useDates } from './lib/prefs.tsx'
import { clearMessages, onMessages, readMessages } from './lib/messages.ts'

// Header button: every pop-up shown in this browser (newest first), including ones already dismissed.
export default function Messages() {
  const { when } = useDates()
  const [open, setOpen] = useState(false)
  const [list, setList] = useState(readMessages)
  const [seen, setSeen] = useState(list[0]?.at ?? '')
  useEffect(() => onMessages(() => setList(readMessages())), [])
  const unread = list.filter((m) => m.at > seen).length
  return (
    <>
      <Tooltip label="Messages">
        <Indicator disabled={unread === 0} label={unread} size={16} color="red">
          <ActionIcon data-guide="header-messages" variant="default" size={36} aria-label={`Messages${unread ? `, ${unread} new` : ''}`}
            onClick={() => { setOpen(true); setSeen(list[0]?.at ?? '') }}><IconBell size={18} /></ActionIcon>
        </Indicator>
      </Tooltip>
      <Drawer opened={open} onClose={() => setOpen(false)} position="right" title={`Messages (${list.length})`}>
        <Stack gap="sm">
          {list.length === 0 && <Text c="dimmed" size="sm">No messages yet. Pop-ups (uploads, payments, errors) are kept here after you dismiss them.</Text>}
          {list.map((m) => (
            <Stack key={m.at + m.title} gap={2} pb="xs" style={{ borderBottom: '1px solid var(--mantine-color-default-border)' }}>
              <Group gap="xs" justify="space-between" wrap="nowrap">
                <Text size="sm" fw={600}>{m.title}</Text>
                {['red', 'orange'].includes(m.color) && <Badge size="xs" color={m.color}>{m.color === 'red' ? 'error' : 'warning'}</Badge>}
              </Group>
              {m.message && <Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>{m.message}</Text>}
              <Text size="xs" c="dimmed">{when(m.at)}</Text>
            </Stack>
          ))}
          {list.length > 0 && <Button variant="subtle" color="red" size="xs" onClick={clearMessages}>Clear messages</Button>}
        </Stack>
      </Drawer>
    </>
  )
}
