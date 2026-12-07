import type { ReactNode } from 'react'
import { Alert, Button, Group, Modal, Stack, Text } from '@mantine/core'

// Presentation only: the caller owns the action. This module must never import a database client.
// Without onConfirm the file can't be saved: the warnings say why and the only way forward is to close.
export default function UploadReviewModal({ opened, onClose, title, summary, warnings, onConfirm, busy = false,
  confirmLabel, notice, children }: {
  opened: boolean; onClose: () => void; title: string; summary: string[]; warnings: string[]
  onConfirm?: () => void; busy?: boolean; confirmLabel?: string; notice?: string; children?: ReactNode
}) {
  return (
    <Modal opened={opened} onClose={onClose} title={title} closeButtonProps={{ 'aria-label': 'Close upload review' }}
      transitionProps={{ duration: 0 }} closeOnClickOutside={!busy} closeOnEscape={!busy} withCloseButton={!busy}>
      <Stack>
        {notice && <Alert color="blue">{notice}</Alert>}
        <Stack gap="xs" data-guide="review-summary">{summary.map((line) => <Text key={line} size="sm">{line}</Text>)}</Stack>
        <div data-guide="review-warnings">
          {warnings.length ? (
            <Alert color={onConfirm ? 'orange' : 'red'} title={onConfirm ? 'Check before uploading' : 'Nothing was saved'}>
              <Stack gap={4}>{warnings.map((warning) => <Text key={warning} size="sm">{warning}</Text>)}</Stack>
            </Alert>
          ) : <Text size="sm">No warnings found.</Text>}
        </div>
        {children}
        <Group justify="end">
          {onConfirm ? <>
            <Button variant="default" disabled={busy} onClick={onClose}>Cancel</Button>
            <Button color={warnings.length ? 'orange' : undefined} loading={busy} onClick={onConfirm}>
              {confirmLabel ?? (warnings.length ? 'Upload anyway' : 'Upload')}
            </Button>
          </> : <Button onClick={onClose}>Close</Button>}
        </Group>
      </Stack>
    </Modal>
  )
}
