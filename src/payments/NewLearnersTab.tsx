import { Button, Card, Group, Stack, Text, Title } from '@mantine/core'
import { IconSend } from '@tabler/icons-react'
import { useDates } from '../lib/prefs.tsx'
import PreviewTable from './PreviewTable.tsx'
import { DraftButtons, Notes, PaymentCard } from './PaymentParts.tsx'
import type { PaymentsState } from './usePayments.ts'

// Sub-tab 2: learners in the latest class list who weren't in any earlier payment, then the finalized new-learner payments.
export default function NewLearnersTab({ p }: { p: PaymentsState }) {
  const { day } = useDates()
  if (!p.base) return <Text c="dimmed">Set the base list first; new registrations are counted against it.</Text>
  return (
    <Stack>
      <Card withBorder>
        <Stack>
          <div>
            <Title order={4}>Tutors with new registrations</Title>
            {p.courses[0] && <Text size="sm" c="dimmed">From the class list of {day(p.courses[0].as_of)}.</Text>}
          </div>
          <Notes p={p} />
          <PreviewTable courses={p.due} onKind={p.setKind} fresh={p.fresh} />
          <Group>
            <Button data-guide="payments-finalize" leftSection={<IconSend size={16} />} disabled={p.archived || p.due.length === 0 || p.missingRate || p.blockedByUnknown} onClick={() => p.setConfirm('new')}>Finalize for Payroll</Button>
            <DraftButtons p={p} courses={p.due} label={`${p.term}-new`} rateMissing={p.missingRate} />
          </Group>
        </Stack>
      </Card>
      {p.later.length > 0 && <Title order={4}>New-registration batches</Title>}
      {[...p.later].reverse().map((run) => <PaymentCard key={run.id} p={p} run={run} source="class list" />)}
    </Stack>
  )
}
