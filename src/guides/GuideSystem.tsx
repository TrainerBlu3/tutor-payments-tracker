import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Accordion, Alert, Button, CloseButton, Drawer, Group, Paper, Popover, Portal, Stack, Text, Title } from '@mantine/core'
import { IconHelp } from '@tabler/icons-react'
import { generalGuide, otherGuides, practice, sections, type AppTab } from './registry.ts'
import { idleGuide, nextStep, previousStep, resumeGuide, startGuide, visitTab } from './guideState.ts'
import { readChoice, saveChoice, type OnboardingChoice } from './guideStorage.ts'
import { useGuideTarget, useModalOpen } from './useGuideTarget.ts'
import TopicGuide, { GuideProgress } from './TopicGuide.tsx'
import GuideText, { GlossaryList, TermsHint } from './GuideText.tsx'
import { hasTerms } from './glossary.ts'
import { guideSteps, topicGuides, type TopicGuide as Topic, type TopicId } from './topicGuides.ts'
import type { PaymentsGuideContext } from './paymentsGuide.ts'
import classes from './Guides.module.css'

function GuideRow({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <Stack gap={6} className={classes.guideRow}>
      <Text fw={600}>{title}</Text>
      <Text size="sm">{description}</Text>
      <Group gap="xs">{children}</Group>
    </Stack>
  )
}

export default function GuideSystem({ userId, activeTab, suspended, topic, onTopic, paymentsContext, onSubTab, onNavigateTab }: {
  userId: string; activeTab: AppTab; suspended: boolean; topic: TopicId | null; onTopic: (topic: TopicId | null) => void
  paymentsContext: PaymentsGuideContext; onSubTab: (tab: string | null) => void; onNavigateTab: (tab: AppTab) => void
}) {
  const [choice, setChoice] = useState<OnboardingChoice | null>(() => {
    try { return readChoice(userId, window.localStorage) } catch { return null }
  })
  const [welcome, setWelcome] = useState(choice === null)
  const [state, setState] = useState(idleGuide)
  const [help, setHelp] = useState(false)
  const [storageUnavailable, setStorageUnavailable] = useState(false)
  const [notice, setNotice] = useState<'exited' | 'paused' | null>(null)
  const [progress, setProgress] = useState<Partial<Record<TopicId, number>>>({})
  const helpButton = useRef<HTMLButtonElement>(null)
  const completionHeading = useRef<HTMLHeadingElement>(null)
  const tipElement = useRef<HTMLDivElement>(null)
  const reminderElement = useRef<HTMLDivElement>(null)
  const current = generalGuide.steps[state.step]
  const running = state.status === 'running'
  const modalOpen = useModalOpen()
  const idle = !help && !suspended && !modalOpen && !topic
  const visible = running && idle
  const reminderVisible = notice !== null && idle
  const anchor = reminderVisible ? 'help' : state.detour ? `nav-${state.detour}` : current.anchor
  useGuideTarget(anchor, visible || reminderVisible)

  useEffect(() => {
    if (!visible) return
    // Only when the tip appears: moving focus on every step would take it off Next. Portal content mounts after this effect.
    const timeout = window.setTimeout(() => tipElement.current?.focus({ preventScroll: true }), 0)
    return () => window.clearTimeout(timeout)
  }, [visible])

  useEffect(() => {
    if (!visible && !reminderVisible) return
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || event.defaultPrevented) return
      if (visible) { closeTour(true); return }
      if (reminderElement.current?.contains(document.activeElement)) helpButton.current?.focus({ preventScroll: true })
      setNotice(null)
    }
    // Capture avoids treating the same Escape that opened the reminder as a dismissal.
    window.addEventListener('keydown', onEscape, visible ? false : true)
    return () => window.removeEventListener('keydown', onEscape, visible ? false : true)
  })

  useEffect(() => {
    if (state.status !== 'completed' || modalOpen) return
    // Portal content mounts after the parent's effect; focus once it is in the document.
    const timeout = window.setTimeout(() => completionHeading.current?.focus(), 0)
    return () => window.clearTimeout(timeout)
  }, [state.status, modalOpen])

  useEffect(() => {
    setState((previous) => visitTab(previous, activeTab))
    // Leaving a guide's tab pauses it where it was.
    if (topic && topicGuides[topic].tab && topicGuides[topic].tab !== activeTab) closeTopic(true)
  }, [activeTab])

  function remember(next: OnboardingChoice) {
    setChoice(next)
    try { if (!saveChoice(userId, next, window.localStorage)) setStorageUnavailable(true) }
    catch { setStorageUnavailable(true) }
  }
  function start() {
    onTopic(null)
    remember('started')
    setWelcome(false)
    setHelp(false)
    setNotice(null)
    setState(startGuide())
    onNavigateTab(generalGuide.steps[0].tab)
  }
  function closeTour(showNotice: boolean) {
    const focused = document.activeElement
    const fallback = showNotice ? document.querySelector<HTMLElement>(`[data-guide="nav-${activeTab}"]`) : helpButton.current
    setState(idleGuide)
    setNotice(showNotice ? 'exited' : null)
    // Preserve focus in the app. Restore it only when the removed tour control owned it.
    window.setTimeout(() => {
      if (focused && !focused.isConnected && document.activeElement === document.body) fallback?.focus({ preventScroll: true })
    }, 0)
  }
  function dismissReminder() {
    const focused = document.activeElement
    setNotice(null)
    window.setTimeout(() => {
      if (focused && !focused.isConnected && document.activeElement === document.body) helpButton.current?.focus({ preventScroll: true })
    }, 0)
  }
  function openHelp() { setNotice(null); setHelp(true) }
  function previous() {
    const result = previousStep(state)
    if (result === state) return
    if (result.step === 0) tipElement.current?.focus({ preventScroll: true }) // Back is about to be disabled
    setState(result)
    onNavigateTab(generalGuide.steps[result.step].tab)
  }
  function next() {
    const result = nextStep(state)
    if (result.status === 'completed') remember('completed')
    else onNavigateTab(generalGuide.steps[result.step].tab)
    setState(result)
  }
  function resume() {
    tipElement.current?.focus({ preventScroll: true })
    setState(resumeGuide(state))
    onNavigateTab(current.tab)
  }
  function openTopic(guide: Topic, fromStart = false) {
    remember(choice === 'completed' ? 'completed' : 'started')
    setWelcome(false)
    setState(idleGuide)
    setHelp(false)
    setNotice(null)
    if (fromStart) setProgress((p) => ({ ...p, [guide.id]: 0 }))
    if (guide.tab) onNavigateTab(guide.tab)
    onTopic(guide.id)
  }
  function closeTopic(paused: boolean) {
    onTopic(null)
    onSubTab(null)
    if (paused && topic && progress[topic]) setNotice('paused')
    else if (paused) setNotice('exited')
    window.setTimeout(() => { if (document.activeElement === document.body) helpButton.current?.focus({ preventScroll: true }) }, 0)
  }

  const expected = sections[current.tab]
  const detour = state.detour ? sections[state.detour] : null
  const tipText = detour ? state.familiarDetour ? `You've already explored ${detour.title}. Your tour can wait.` : detour.description : expected.description
  const tourDone = choice === 'completed'
  const startTopic = (guide: Topic, filled = false) => {
    const step = progress[guide.id] ?? 0
    return step > 0 ? <>
      <Button size="xs" variant={filled ? 'filled' : 'default'} onClick={() => openTopic(guide)}>Continue from step {step + 1} of {guideSteps(guide, paymentsContext).length}</Button>
      <Button size="xs" variant="subtle" aria-label={`Start ${guide.title} over`} onClick={() => openTopic(guide, true)}>Start over</Button>
    </> : <Button size="xs" variant={filled ? 'filled' : 'default'} onClick={() => openTopic(guide)}>Start {guide.title}</Button>
  }
  return (
    <>
      <Popover opened={reminderVisible} onDismiss={dismissReminder} trapFocus={false} returnFocus={false} withRoles={false}
        position="bottom-end" width="min(20rem, calc(100vw - 24px))" offset={12} withArrow transitionProps={{ duration: 0 }} closeOnEscape={false} zIndex={215}>
        <Popover.Target><Button ref={helpButton} variant="default" leftSection={<IconHelp size={16} />} data-guide="help" onClick={openHelp}
          aria-describedby={reminderVisible ? 'help-reminder-copy' : undefined}>Help</Button></Popover.Target>
        <Popover.Dropdown ref={reminderElement} role="region" aria-label="Help reminder" className={classes.reminder}>
          <Group gap="xs" align="start" wrap="nowrap">
            <Stack gap={4} role="status" aria-live="polite" aria-atomic="true">
              <Text fw={600}>{notice === 'paused' ? 'Your guide is paused' : 'Need help later?'}</Text>
              <Text id="help-reminder-copy" size="sm">{notice === 'paused' ? 'Pick it up where you left off from Help.' : 'You can find all your guides here anytime.'}</Text>
            </Stack>
            <CloseButton aria-label="Dismiss Help reminder" onClick={dismissReminder} size="sm" />
          </Group>
        </Popover.Dropdown>
      </Popover>

      {welcome && idle && (
        <Portal>
          <Paper className={classes.dock} p="lg" shadow="lg" role="region" aria-label="Welcome to Enrollment Tracker">
            <Stack gap="sm">
              <Title order={3}>Welcome to Enrollment Tracker</Title>
              <Text size="sm">New here? Take a short tour to find your way around. You can exit at any time and restart from Help.</Text>
              <Group>
                <Button onClick={start}>Start Tour</Button>
                <Button variant="default" onClick={() => { remember('skipped'); setWelcome(false) }}>Not Now</Button>
              </Group>
            </Stack>
          </Paper>
        </Portal>
      )}

      <Drawer opened={help} onClose={() => setHelp(false)} title="Help Center" position="right" closeButtonProps={{ 'aria-label': 'Close Help Center' }}>
        <Stack gap="xl">
          {storageUnavailable && <Alert color="orange">Your browser cannot save your choice. You may see the welcome message again next time.</Alert>}
          {running && <Button variant="light" onClick={() => setHelp(false)}>Resume current tour</Button>}
          <Stack gap="sm">
            <Title order={4}>New here? Follow these in order</Title>
            <GuideRow title="1. Find your way around" description={generalGuide.description}>
              <Button size="xs" variant={tourDone ? 'default' : 'filled'} onClick={start}>{choice === null || choice === 'skipped' ? 'Start general tour' : 'Restart general tour'}</Button>
            </GuideRow>
            <GuideRow title={`2. ${topicGuides.payments.title}`} description={topicGuides.payments.description}>
              {startTopic(topicGuides.payments, tourDone)}
            </GuideRow>
            <GuideRow title={`3. ${practice.title}`} description={practice.description}>
              <Button size="xs" variant="default" component="a" href="./training.html">Start {practice.title}</Button>
            </GuideRow>
          </Stack>
          <Stack gap="sm">
            <Title order={4}>The rest of the app</Title>
            {otherGuides.map((guide) => (
              <GuideRow key={guide.id} title={guide.title} description={guide.description}>{startTopic(guide)}</GuideRow>
            ))}
          </Stack>
          <Accordion variant="contained">
            <Accordion.Item value="words">
              <Accordion.Control>Words used in this app</Accordion.Control>
              <Accordion.Panel><Stack gap="sm"><GlossaryList /></Stack></Accordion.Panel>
            </Accordion.Item>
          </Accordion>
        </Stack>
      </Drawer>

      {visible && (
        <Portal>
          <Paper ref={tipElement} tabIndex={-1} className={classes.dock} p="md" shadow="lg" role="dialog" aria-labelledby="general-tour-label">
            <Stack gap="sm">
              <GuideProgress id="general-tour-label" title={generalGuide.title} step={state.step + 1} total={generalGuide.steps.length} />
              <Title order={4}>{detour ? `You opened ${detour.title}` : expected.title}</Title>
              <div aria-live="polite">
                <Text size="sm"><GuideText text={tipText} /></Text>
                <Text size="sm" mt="xs">{detour ? `Let's get back to ${expected.title}.` : current.followUp}</Text>
              </div>
              {state.step === 0 && !detour && hasTerms(tipText) && <TermsHint />}
              <Group justify="space-between" gap="xs">
                <Button size="xs" variant="subtle" onClick={() => closeTour(true)}>Exit</Button>
                <Group gap="xs">
                  <Button size="xs" variant="default" disabled={state.step === 0} onClick={previous}>Back</Button>
                  {detour ? <Button size="xs" onClick={resume}>Resume tour</Button>
                    : <Button size="xs" onClick={next}>{state.step === generalGuide.steps.length - 1 ? 'Finish' : 'Next'}</Button>}
                </Group>
              </Group>
            </Stack>
          </Paper>
        </Portal>
      )}

      {state.status === 'completed' && idle && (
        <Portal>
          <Paper className={classes.dock} p="lg" shadow="lg" role="region" aria-label="Tour complete">
            <Stack gap="lg">
              <Stack gap="xs">
                <Title ref={completionHeading} tabIndex={-1} order={3}>You're all set!</Title>
                <Text>You've seen the main parts of Enrollment Tracker. Next, the Payments guide shows how a batch goes from upload to Payroll. Help keeps every guide, so you can come back anytime.</Text>
              </Stack>
              <Stack gap="sm">
                <Button fullWidth className={classes.completionAction} classNames={{ label: classes.actionLabel }} onClick={() => openTopic(topicGuides.payments, true)}>Start Payments guide</Button>
                <div className={classes.completionActions}>
                  <Button variant="default" fullWidth className={classes.completionAction} classNames={{ label: classes.actionLabel }} onClick={() => { setState(idleGuide); openHelp() }}>Explore Help</Button>
                  <Button variant="default" fullWidth className={classes.completionAction} classNames={{ label: classes.actionLabel }} onClick={() => closeTour(false)}>Done</Button>
                </div>
              </Stack>
            </Stack>
          </Paper>
        </Portal>
      )}

      {topic && <TopicGuide key={topic} guide={topicGuides[topic]} step={progress[topic] ?? 0} context={paymentsContext} onSubTab={onSubTab}
        onStep={(step) => setProgress((p) => ({ ...p, [topic]: step }))}
        onExit={() => closeTopic(true)} onDone={() => closeTopic(false)} onHelp={() => { closeTopic(false); openHelp() }} />}
    </>
  )
}
