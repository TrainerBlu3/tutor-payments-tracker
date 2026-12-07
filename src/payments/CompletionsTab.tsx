import { Button, Card, Group, Stack, Text, Title } from '@mantine/core'
import { Help } from '../lib/ui.tsx'
import { IconSend } from '@tabler/icons-react'
import { useDates } from '../lib/prefs.tsx'
import { UNKNOWN } from './shared.ts'
import PreviewTable from './PreviewTable.tsx'
import { DraftButtons, PaymentCard } from './PaymentParts.tsx'
import type { PaymentsState } from './usePayments.ts'

// Sub-tab 3: learners whose Final Grade is above 0 and haven't had a completion fee yet, then the finalized completion payments.
export default function CompletionsTab({ p }: { p: PaymentsState }) {
  const { day } = useDates()
  const { completions, dueDone } = p
  const rateMissing = dueDone.some((c) => c.rate === null)
  return (
    <Stack>
      <Card withBorder>
        <Stack>
          <div>
            <Group gap={4}>
              <Title order={4}>Tutors with new completions</Title>
              <Help>A registration counts once, when its Final Grade is a number above 0. A grade of 0, a blank or a letter code such as
                W (withdrawn) doesn't count. Completions stay claimable after a term is archived (late grades, extensions).</Help>
            </Group>
            <Text size="sm" c="dimmed">
              {completions[0]
                ? `Grades from the class list of ${day(completions[0].as_of)}.`
                : 'No grades yet. Upload a class list with a Final Grade column.'}
            </Text>
          </div>
          {rateMissing && <Text size="sm" c="var(--app-warning)">The completion rate isn't set. Enter it in Settings (your name, top right) first.</Text>}
          {completions[0] && <PreviewTable courses={dueDone} onKind={p.setKind} />}
          {completions[0] && (
            <Group>
              <Button disabled={dueDone.length === 0 || rateMissing || dueDone.some((c) => c.instructor === UNKNOWN)}
                leftSection={<IconSend size={16} />} onClick={() => p.setConfirm('done')}>Finalize for Payroll</Button>
              <DraftButtons p={p} courses={dueDone} label={`${p.term}-completions`} rateMissing={rateMissing} />
            </Group>
          )}
        </Stack>
      </Card>
      {p.completionRuns.length > 0 && <Title order={4}>Completion batches</Title>}
      {[...p.completionRuns].reverse().map((run) => <PaymentCard key={run.id} p={p} run={run} source="grades" />)}
    </Stack>
  )
}
