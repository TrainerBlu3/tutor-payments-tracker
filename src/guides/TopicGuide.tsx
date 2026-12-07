import { useEffect, useState } from 'react'
import { Button, Group, Progress, Stack, Text, Tour } from '@mantine/core'
import UploadReviewModal from '../components/UploadReviewModal.tsx'
import { guideSteps, stepText, type TopicGuide as Guide } from './topicGuides.ts'
import type { PaymentsGuideContext } from './paymentsGuide.ts'
import { useGuideTarget, useModalOpen } from './useGuideTarget.ts'
import GuideText, { TermsHint } from './GuideText.tsx'
import { hasTerms } from './glossary.ts'
import classes from './Guides.module.css'

export function GuideProgress({ id, title, step, total }: { id: string; title: string; step: number; total: number }) {
  return (
    <Stack gap={6}>
      <Group justify="space-between" gap="xs">
        <Text id={id} size="xs" fw={600}>{title}</Text>
        <Text size="xs">Step {step} of {total}</Text>
      </Group>
      <Progress size={3} color="lake" value={step / total * 100} aria-hidden />
    </Stack>
  )
}

// A guide that explains one part of the app, step by step. It only reads the screen and opens sub-tabs.
export default function TopicGuide({ guide, step: savedStep, context, onStep, onExit, onDone, onHelp, onSubTab }: {
  guide: Guide; step: number; context: PaymentsGuideContext; onStep: (step: number) => void
  onExit: () => void; onDone: () => void; onHelp: () => void; onSubTab: (tab: string) => void
}) {
  const [example, setExample] = useState(false)
  const [finished, setFinished] = useState(false)
  const modalOpen = useModalOpen()
  const steps = guideSteps(guide, context)
  // The list can shrink while the guide is open or paused: setting the base list removes a step.
  const step = Math.min(savedStep, steps.length - 1)
  const current = steps[step]
  const target = useGuideTarget(current.anchor, !modalOpen && !finished)
  const missing = !target
  const text = stepText(current, context, missing)
  const last = step === steps.length - 1
  useEffect(() => { if (current.subTab) onSubTab(current.subTab) }, [current.subTab, onSubTab])
  function next() { if (last) { setFinished(true); onStep(0) } else onStep(step + 1) }
  const isPayments = guide.id === 'payments'
  return (
    <>
      <Tour.Root active={!modalOpen} step={step} stepsCount={steps.length} withOverlay={false}
        withKeyboardNavigation={false} onClose={finished ? onDone : onExit} transitionProps={{ duration: 0 }} zIndex={220}>
        {/* Mantine keeps the first position when only the target changes, so each anchor gets a fresh tooltip. */}
        <Tour.Tooltip key={finished ? 'finished' : current.anchor} targetElement={finished ? null : target} position="bottom-start" mounted={!modalOpen}
          className={classes.tooltip} aria-labelledby="topic-guide-label">
          <Stack gap="sm">
            {finished ? <Text id="topic-guide-label" size="xs" fw={600}>{guide.title}</Text>
              : <GuideProgress id="topic-guide-label" title={guide.title} step={step + 1} total={steps.length} />}
            <Tour.Title mb={0}>{finished ? isPayments ? 'Ready for safe practice' : 'That’s this guide done' : current.title}</Tour.Title>
            <Tour.Body>
              <Text size="sm" aria-live="polite">
                {finished ? isPayments ? 'You have seen the whole Payments job. Try it with sample data in Payments Practice, where nothing is real.'
                  : 'Reopen it from Help whenever you need it. Help also lists the guides for the rest of the app.'
                  : <GuideText text={text} title={current.title} />}
              </Text>
              {!finished && step === 0 && hasTerms(text, current.title) && <TermsHint />}
            </Tour.Body>
            {!finished && current.practiceLink && missing && <Button component="a" href="./training.html" variant="default">Practise with sample data</Button>}
            {!finished && current.example && <Button variant="default" onClick={() => setExample(true)}>Open review example</Button>}
            {finished ? (
              <Group justify="space-between" gap="xs">
                <Button size="xs" variant="subtle" onClick={onDone}>Done</Button>
                <Group gap="xs">
                  {isPayments ? <>
                    <Button size="xs" variant="default" onClick={onHelp}>More guides</Button>
                    <Button size="xs" component="a" href="./training.html">Start practice</Button>
                  </> : <Button size="xs" onClick={onHelp}>More guides</Button>}
                </Group>
              </Group>
            ) : (
              <Group justify="space-between" gap="xs">
                <Button size="xs" variant="subtle" onClick={onExit}>Exit</Button>
                <Group gap="xs">
                  <Button size="xs" variant="default" disabled={step === 0} onClick={() => onStep(step - 1)}>Back</Button>
                  <Button size="xs" onClick={next}>{last ? 'Finish' : 'Next'}</Button>
                </Group>
              </Group>
            )}
          </Stack>
        </Tour.Tooltip>
      </Tour.Root>
      <UploadReviewModal opened={example} onClose={() => setExample(false)} title="EXAMPLE — Review upload"
        summary={['Sample Class List — fictional data', 'Term: Fall 2026 · Data as of September 27, 2026', '2 registrations in 1 course']}
        warnings={['One sample course has no registrations. In real work, check the report’s filters before confirming.']}
        notice="This is a read-only example. Neither button uploads or saves anything."
        confirmLabel="Close example" onConfirm={() => setExample(false)}>
        <Text size="sm">In the real review window, Cancel saves nothing and Upload saves the checked report. An orange box shows what needs attention.</Text>
      </UploadReviewModal>
    </>
  )
}
