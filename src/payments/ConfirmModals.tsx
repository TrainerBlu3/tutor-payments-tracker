import { useState, type ReactNode } from 'react'
import { Button, Group, Modal, Stack, Text, TextInput } from '@mantine/core'
import { supabase } from '../lib/supabase.ts'
import { termName } from '../lib/terms.tsx'
import { amount, money, sum } from './shared.ts'
import type { Confirm, PaymentsState } from './usePayments.ts'

// One pop-up: text, Cancel, and the action button. (Top level, so typing in it doesn't remount it.)
function Ask({ id, p, onClose, title, children, action, color, disabled }: {
  id: Exclude<Confirm, null>; p: PaymentsState; onClose: () => void; title: string; children: ReactNode
  action: { label: string; run: () => void }; color?: string; disabled?: boolean
}) {
  return (
    <Modal opened={p.confirm === id} onClose={onClose} title={title}>
      <Stack>
        {children}
        <Group justify="end">
          <Button variant="default" onClick={onClose}>Cancel</Button>
          <Button color={color} disabled={disabled} loading={p.busy === id} onClick={action.run}>{action.label}</Button>
        </Group>
      </Stack>
    </Modal>
  )
}

// The "are you sure?" pop-ups for every permanent step: set base list, finalize, undo, archive, purge.
export default function ConfirmModals({ p }: { p: PaymentsState }) {
  const [purgeWord, setPurgeWord] = useState('')
  const { term, due, baseDue, dueDone, late } = p
  const name = term ? termName(term) : ''
  const close = () => { p.setConfirm(null); setPurgeWord('') }

  return (
    <>
      <Ask p={p} onClose={close} id="base" title="Set this as the base list?" action={{
        label: 'Set as base list',
        run: () => p.act('base', () => supabase.rpc('finalize_payment', { p_report_id: p.courses[0].report_id, p_term: term,
          p_late: Object.entries(late).flatMap(([crn, ids]) => ids.map((student_id) => ({ crn, student_id }))) }), 'Base list set'),
      }}>
        <Text size="sm">
          {sum(baseDue, (c) => c.students.length)} registrations in {due.length} courses, {money(sum(baseDue, (c) => amount(c) ?? 0))}, are claimed as Payroll batch 1 (base list) for {name}.
          {p.lateCount > 0 && ` ${p.lateCount} late registration${p.lateCount === 1 ? ' is' : 's are'} left out and will appear under New registrations.`}
          {' '}Later class lists are compared against it. You can undo this until the next batch is finalized.
        </Text>
      </Ask>
      <Ask p={p} onClose={close} id="new" title="Finalize this batch for Payroll?" action={{
        label: 'Finalize', run: () => p.act('new', () => supabase.rpc('finalize_payment', { p_report_id: p.courses[0].report_id, p_term: term }), 'Batch finalized for Payroll'),
      }}>
        <Text size="sm">
          {sum(due, (c) => c.students.length)} new registrations in {due.length} courses, {money(sum(due, (c) => amount(c) ?? 0))}, will be claimed in this Payroll batch.
          They won't be claimed again in later batches, even if they drop and re-register.
        </Text>
      </Ask>
      <Ask p={p} onClose={close} id="done" title="Finalize these completions?" action={{
        label: 'Finalize', run: () => p.act('done', () => supabase.rpc('finalize_completions', { p_report_id: p.completions[0].report_id, p_term: term }), 'Completions finalized'),
      }}>
        <Text size="sm">
          {sum(dueDone, (c) => c.students.length)} completions in {dueDone.length} courses, {money(sum(dueDone, (c) => amount(c) ?? 0))}, will be claimed in this Payroll batch.
          Each registration's completion is claimed only once.
        </Text>
      </Ask>
      <Ask p={p} onClose={close} id="undoLast" title="Undo this batch?" color="red" action={{
        label: 'Undo batch', run: () => p.act('undoLast', () => supabase.rpc('undo_last_payment', { p_term: term }), 'Batch undone'),
      }}>
        <Text size="sm">
          The most recent Payroll batch for {name} is removed: its {p.lastRun && sum(p.summaries[p.lastRun.id] ?? [], (c) => c.students)} registrations count
          as not claimed again and reappear in the next report. Use this for a batch finalized by mistake; it's recorded in the audit log.
        </Text>
      </Ask>
      <Ask p={p} onClose={close} id="undo" title="Undo the base list?" color="red" action={{
        label: 'Undo base list', run: () => p.act('undo', () => supabase.rpc('undo_base_list', { p_term: term }), 'Base list undone'),
      }}>
        <Text size="sm">Batch 1 (the base list) for {name} is removed and its registrations count as not claimed again. The undo is recorded in the audit log.</Text>
      </Ask>
      <Ask p={p} onClose={close} id="archive" title={`Archive ${name}?`} color={undefined} action={{
        label: 'Archive', run: () => p.act('archive', () => supabase.rpc('set_term_archived', { p_term: term, p_archived: true }), 'Term archived'),
      }}>
        <Text size="sm">
          Do this once registration batches for the term are done. Its batches and submitted marks are kept and stay viewable from the Term menu.
          No new registration batches can be finalized, but completion batches still can, since late grades and extensions can come a term later.
          You can restore it later.
        </Text>
      </Ask>
      <Ask p={p} onClose={close} id="purge" title="Purge all payment data?" color="red" disabled={purgeWord !== 'PURGE'} action={{
        label: 'Purge',
        run: async () => {
          await p.act('purge', () => supabase.rpc('purge_payment_data', { p_confirm: purgeWord }), 'Payment data purged')
          setPurgeWord('')
          p.setTerm(null)
          await p.loadTerms()
        },
      }}>
        <Text size="sm">
          For testing only. This deletes every uploaded class list and every Payroll batch in every term (including base lists and submitted marks),
          the course offerings and the rate types chosen per course. Tutor pay rates and Brightspace courses are kept. It can't be undone;
          the purge itself is recorded in the audit log.
        </Text>
        <TextInput label="Type PURGE to confirm" value={purgeWord} onChange={(e) => setPurgeWord(e.currentTarget.value)} />
      </Ask>
    </>
  )
}
