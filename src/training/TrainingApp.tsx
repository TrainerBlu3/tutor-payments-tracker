import { useEffect, useReducer, useRef, useState, type ReactNode } from 'react'
import { Alert, Badge, Box, Button, Card, Checkbox, Container, Group, List, Modal, Progress, Select, Stack, Stepper, Table, Text, TextInput, Title } from '@mantine/core'
import UploadReviewModal from '../components/UploadReviewModal.tsx'
import { classSamples, sampleTerm, type ClassSample } from './fixtures.ts'
import GuideText from '../guides/GuideText.tsx'
import { batchTutors, canFinish, droppedSinceBase, initialTraining, newRegistrations, tutorOf, trainingReducer, trainingStep, trainingSteps, type Batch } from './trainingState.ts'
import classes from './Training.module.css'

function Registrations({ label, rows }: { label: string; rows: Batch['rows'] }) {
  return (
    <Table.ScrollContainer type="native" minWidth={510} tabIndex={0} role="region" aria-label={label} className={classes.tableScroll}>
      <Table withTableBorder>
        <Table.Thead><Table.Tr><Table.Th>Student ID</Table.Th><Table.Th>Name</Table.Th><Table.Th>Course</Table.Th></Table.Tr></Table.Thead>
        <Table.Tbody>{rows.map((row) => <Table.Tr key={row.crn + row.student_id}><Table.Td>{row.student_id}</Table.Td><Table.Td>{row.first_name} {row.last_name}</Table.Td><Table.Td>{row.subject} {row.number}</Table.Td></Table.Tr>)}</Table.Tbody>
      </Table>
    </Table.ScrollContainer>
  )
}

function Step({ title, intro, children }: { title: string; intro: string; children: ReactNode }) {
  return (
    <Card withBorder>
      <Stack>
        <div><Title order={2} size="h3">{title}</Title><Text size="sm" mt={4}><GuideText text={intro} title={title} /></Text></div>
        {children}
      </Stack>
    </Card>
  )
}

export default function TrainingApp() {
  const [state, dispatch] = useReducer(trainingReducer, initialTraining)
  const [sample, setSample] = useState<ClassSample>('complete')
  const [reset, setReset] = useState(false)
  const completionHeading = useRef<HTMLHeadingElement>(null)
  const stepHeading = useRef<HTMLDivElement>(null)
  useEffect(() => { if (state.completed) completionHeading.current?.focus() }, [state.completed])
  const step = trainingStep(state)
  useEffect(() => { if (step > 0 && !state.completed) stepHeading.current?.focus({ preventScroll: false }) }, [step, state.completed])
  const restart = () => { dispatch({ type: 'reset' }); setSample('complete'); setReset(false) }
  const fresh = newRegistrations(state)
  const dropped = droppedSinceBase(state)
  return (
    <>
      <Box component="header" pos="sticky" top={0} style={{ zIndex: 100, borderBottom: '2px solid var(--mantine-color-sunset-6)', background: 'var(--mantine-color-body)' }}>
        <Container size="lg" py="sm">
          <Group justify="space-between">
            <Group gap="xs"><Badge color="sunset" size="lg">TRAINING</Badge><Text fw={700}>Enrollment Tracker · Payments Practice</Text></Group>
            <Button component="a" href="./" variant="default">Exit training</Button>
          </Group>
          <Text size="sm" mt={4}>Fictional data only. No live connections or payment actions. Exit or reload clears this practice.</Text>
        </Container>
      </Box>
      <Container component="main" className={classes.practice} size="lg" py="xl">
        {state.completed ? (
          <Card withBorder p="xl" role="region" aria-label="Training completed" aria-live="polite">
            <Stack>
              <Title ref={completionHeading} tabIndex={-1} order={1} size="h2">Training completed</Title>
              <Text>You took a sample term from the first upload to Submitted: Course Offerings, a Class List, the base list, a later list with new registrations, and marking each batch.</Text>
              <Alert color="green">No real data was uploaded and no Payroll batch was created. In normal work, check the source reports and follow your office’s process before confirming an import.</Alert>
              <Group><Button component="a" href="./">Return to app</Button><Button variant="default" onClick={restart}>Repeat training</Button></Group>
            </Stack>
          </Card>
        ) : (
          <Stack gap="lg">
            <Group justify="space-between"><div><Title order={1} size="h2">Prepare a sample term</Title><Text size="sm">Do the whole job once, with nothing at stake. Amounts are left out: Payroll calculates them from the real rates.</Text></div>
              <Button variant="subtle" onClick={() => setReset(true)}>Reset training</Button></Group>
            <Stack gap={4} className={classes.compactProgress}><Text size="sm" fw={600}>Step {step + 1} of {trainingSteps.length} · {trainingSteps[step]}</Text>
              <Progress value={step / trainingSteps.length * 100} aria-label="Training progress" aria-valuetext={`Step ${step + 1} of ${trainingSteps.length}`} /></Stack>
            <Box className={classes.detailedProgress} role="progressbar" aria-label="Training progress" aria-valuemin={0} aria-valuemax={trainingSteps.length} aria-valuenow={step} aria-valuetext={`Step ${step + 1} of ${trainingSteps.length}`}>
              <Box aria-hidden="true" inert><Stepper active={step} size="sm" allowNextStepsSelect={false}>
                {trainingSteps.map((label) => <Stepper.Step key={label} label={label} allowStepClick={false} />)}
              </Stepper></Box>
            </Box>
            {state.error && <Alert color="red" title="Could not read the sample" role="alert">{state.error}</Alert>}

            <div ref={stepHeading} tabIndex={-1} className={classes.stepFocus}>
              {step === 0 && <Step title="Choose the term" intro="In the real app, everything on the Payments page belongs to the term selected at the top.">
                <Select label="Term" w={260} maw="100%" classNames={{ input: classes.sampleInput }} placeholder="Choose sample term" allowDeselect={false} value={state.term}
                  onChange={(value) => value && dispatch({ type: 'term', value })} data={[sampleTerm]} />
              </Step>}

              {step === 1 && <Step title="Upload Course Offerings" intro="This report supplies the term’s courses, tutor names and dates. It goes first, once per term. Every upload opens a review window before anything is saved.">
                <Group><Button onClick={() => dispatch({ type: 'review-offerings' })}>Load sample Course Offerings</Button></Group>
              </Step>}

              {step === 2 && <Step title="Upload a Class List" intro="The Class List shows registrations at its “Data as of” date. Try the warning and wrong-report samples too, to see what a problem looks like. Only built-in samples can be loaded here.">
                <Group align="end">
                  <Select id="training-class-sample" label="Class List sample" w={360} maw="100%" value={sample} allowDeselect={false} data={classSamples}
                    onChange={(value) => { if (classSamples.some((item) => item.value === value)) { setSample(value as ClassSample); dispatch({ type: 'cancel' }) } }} />
                  <Button onClick={() => dispatch({ type: 'review-class-list', sample })}>Load sample Class List</Button>
                </Group>
                <Table.ScrollContainer type="native" minWidth={540} tabIndex={0} role="region" aria-label="Sample courses table" className={classes.tableScroll}><Table withTableBorder><Table.Thead><Table.Tr><Table.Th>Course</Table.Th><Table.Th>CRN</Table.Th><Table.Th>Tutor</Table.Th></Table.Tr></Table.Thead>
                  <Table.Tbody>{state.offerings.map((course) => <Table.Tr key={course.crn}><Table.Td>{course.subject} {course.course} {course.section}</Table.Td><Table.Td>{course.crn}</Table.Td><Table.Td>{course.instructor}</Table.Td></Table.Tr>)}</Table.Tbody>
                </Table></Table.ScrollContainer>
              </Step>}

              {step === 3 && state.report && <Step title="Set the base list" intro={`${state.report.rows.length} fictional registrations, data as of ${state.report.asOf.replace('T', ' ')}. The baseline is the stable-list date, normally day 18 of the term. Everyone on the list at that date goes into Payroll batch 1.`}>
                {state.report.warnings.length ? <Alert color="orange" title="Warnings to review">{state.report.warnings.map((warning) => <Text key={warning} size="sm">{warning}</Text>)}<Text size="sm" mt="xs">In real work, check the report’s filters with the office. Training explains where warnings appear; it does not decide whether a real report is safe to use.</Text></Alert> : null}
                <TextInput label="Baseline date — read-only example" type="date" value={sampleTerm.baseline} readOnly w={270} />
                <Registrations label="Sample registrations table" rows={state.report.rows} />
                <Group>
                  <Button onClick={() => dispatch({ type: 'set-base' })}>Set as base list</Button>
                  {!!state.report.warnings.length && <Button variant="default" onClick={restart}>Start again with the complete sample</Button>}
                </Group>
              </Step>}

              {step === 4 && <Step title="Claim new registrations" intro="Weeks later the office uploads a newer Class List. The app compares it with every earlier batch, so each registration is claimed only once.">
                {!state.later ? <Group><Button onClick={() => dispatch({ type: 'review-later' })}>Load later Class List</Button></Group> : <>
                  <Registrations label="New registrations table" rows={fresh} />
                  {dropped.length > 0 && <Text size="sm">{dropped.map((row) => `${row.first_name} ${row.last_name}`).join(', ')} dropped after the baseline. They stay claimed in the base list, and there is nothing to do.</Text>}
                  <Group><Button onClick={() => dispatch({ type: 'finalize-new' })}>Finalize for Payroll</Button></Group>
                </>}
              </Step>}

              {step === 5 && <Step title="Mark batches as Submitted" intro="In real work you send the Payroll memo first, then mark each tutor Submitted. Tick every tutor in both batches to finish.">
                {state.batches.map((batch, index) => (
                  <Stack key={batch.label} gap="xs">
                    <Text fw={600}>{batch.label}</Text>
                    <List spacing={6} listStyleType="none" withPadding={false}>
                      {batchTutors(state, batch).map((tutor) => (
                        <List.Item key={tutor}>
                          <Checkbox label={`${tutor}: ${batch.rows.filter((row) => tutorOf(state, row) === tutor).length} registrations`} checked={batch.submitted.includes(tutor)}
                            onChange={() => dispatch({ type: 'toggle-submitted', batch: index, tutor })} />
                        </List.Item>
                      ))}
                    </List>
                  </Stack>
                ))}
                <Group><Button disabled={!canFinish(state)} onClick={() => dispatch({ type: 'finish' })}>Finish training</Button></Group>
              </Step>}
            </div>
          </Stack>
        )}
      </Container>

      <UploadReviewModal opened={!!state.pending} onClose={() => dispatch({ type: 'cancel' })}
        title={`TRAINING — Review ${state.pending?.kind === 'offerings' ? 'Course Offerings' : 'Class List'}`}
        summary={state.pending?.summary ?? []} warnings={state.pending?.warnings ?? []}
        notice="TRAINING: confirming updates only the temporary sample data on this page. Nothing is sent to a server."
        confirmLabel="Confirm training import" onConfirm={() => dispatch({ type: 'confirm' })}>
        <Text size="sm">Check the summary above. Warnings appear in orange. Cancel keeps your current data; Confirm training import keeps the reviewed sample in this tab.</Text>
      </UploadReviewModal>
      <Modal opened={reset} onClose={() => setReset(false)} title="TRAINING — Reset practice?" closeButtonProps={{ 'aria-label': 'Close reset confirmation' }}>
        <Stack><Text>Clear this tab’s sample data and start again? Nothing outside this practice will change.</Text>
          <Group justify="end"><Button variant="default" onClick={() => setReset(false)}>Keep practising</Button><Button onClick={restart}>Reset sample data</Button></Group></Stack>
      </Modal>
    </>
  )
}
