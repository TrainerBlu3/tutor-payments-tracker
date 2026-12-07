import { useState } from 'react'
import { Popover, Text, UnstyledButton } from '@mantine/core'
import { glossary, splitTerms, type GlossaryEntry } from './glossary.ts'
import classes from './Guides.module.css'

function Term({ text, entry }: { text: string; entry: GlossaryEntry }) {
  const [opened, setOpened] = useState(false)
  return (
    // Above the guide tips, which sit at 220.
    <Popover opened={opened} onChange={setOpened} width={280} position="top" withArrow shadow="md" zIndex={240} transitionProps={{ duration: 0 }}>
      <Popover.Target>
        <UnstyledButton className={classes.term} onClick={() => setOpened((o) => !o)}
          // Escape closes the explanation only, not the guide it sits in. The attribute is how Mantine's Tour lets a control keep Escape.
          data-mantine-stop-propagation={opened || undefined}
          onKeyDown={(event) => { if (event.key === 'Escape' && opened) { event.stopPropagation(); setOpened(false) } }}>{text}</UnstyledButton>
      </Popover.Target>
      <Popover.Dropdown>
        <Text size="sm" fw={600}>{entry.name}</Text>
        <Text size="sm">{entry.definition}</Text>
      </Popover.Dropdown>
    </Popover>
  )
}

// Text with the app's own words underlined; clicking one explains it.
export default function GuideText({ text, title }: { text: string; title?: string }) {
  return <>{splitTerms(text, title).map((part, index) => typeof part === 'string' ? part : <Term key={index} text={part.text} entry={part.entry} />)}</>
}

export function TermsHint() {
  return <Text size="xs" c="dimmed">Underlined words explain themselves: click one.</Text>
}

export function GlossaryList() {
  return glossary.map((entry) => (
    <div key={entry.name}>
      <Text size="sm" fw={600}>{entry.name}</Text>
      <Text size="sm">{entry.definition}</Text>
    </div>
  ))
}
