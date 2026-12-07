import type { ReactNode } from 'react'
import { ActionIcon, Group, Popover, Text, Title } from '@mantine/core'
import { IconHelpCircle } from '@tabler/icons-react'

// A "?" next to a short line: the longer explanation (rules, how it works) opens on click.
export function Help({ children, label = 'More about this' }: { children: ReactNode; label?: string }) {
  return (
    <Popover width={360} position="bottom-start" withArrow shadow="md">
      <Popover.Target>
        <ActionIcon variant="subtle" color="gray" size="sm" aria-label={label} style={{ verticalAlign: 'middle' }}>
          <IconHelpCircle size={16} />
        </ActionIcon>
      </Popover.Target>
      <Popover.Dropdown><Text size="sm">{children}</Text></Popover.Dropdown>
    </Popover>
  )
}

// Every tab opens the same way: the title (with an optional "?" for the explanation) on the left, its controls on the
// right. A description is only for something that changes with the data; explanations belong behind the "?".
export function PageHeader({ title, description, help, children }: { title: string; description?: ReactNode; help?: ReactNode; children?: ReactNode }) {
  return (
    <Group justify="space-between" align="center" gap="md">
      <div>
        <Group gap={4} wrap="nowrap">
          <Title order={3}>{title}</Title>
          {help && <Help>{help}</Help>}
        </Group>
        {description && <Text size="sm" c="dimmed">{description}</Text>}
      </div>
      {children && <Group align="end" gap="sm">{children}</Group>}
    </Group>
  )
}
