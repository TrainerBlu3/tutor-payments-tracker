import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sampleTerm } from './fixtures.ts'
import { canFinish, droppedSinceBase, initialTraining, newRegistrations, trainingReducer as reduce, trainingStep, batchTutors, type TrainingState } from './trainingState.ts'

const selected = () => reduce(initialTraining, { type: 'term', value: sampleTerm.value })
const offerings = () => reduce(reduce(selected(), { type: 'review-offerings' }), { type: 'confirm' })
const loaded = () => reduce(reduce(offerings(), { type: 'review-class-list', sample: 'complete' }), { type: 'confirm' })
const based = () => reduce(loaded(), { type: 'set-base' })
const later = () => reduce(reduce(based(), { type: 'review-later' }), { type: 'confirm' })
const finalized = () => reduce(later(), { type: 'finalize-new' })
const tickAll = (state: TrainingState) => state.batches.reduce((s, batch, index) =>
  batchTutors(state, batch).reduce((acc, tutor) => reduce(acc, { type: 'toggle-submitted', batch: index, tutor }), s), state)

test('review and cancel never save sample data; confirmation is explicit', () => {
  const review = reduce(selected(), { type: 'review-offerings' })
  assert.equal(review.offerings.length, 0)
  assert.equal(review.pending?.kind, 'offerings')
  assert.equal(reduce(review, { type: 'cancel' }).offerings.length, 0)
  const confirmed = reduce(review, { type: 'confirm' })
  assert.equal(confirmed.offerings.length, 2)
  assert.equal(trainingStep(confirmed), 2)
  assert.equal(reduce(confirmed, { type: 'confirm' }), confirmed)
  assert.equal(reduce(confirmed, { type: 'term', value: sampleTerm.value }), confirmed)
})

test('complete and warning samples use the existing parsers and warnings', () => {
  const complete = reduce(offerings(), { type: 'review-class-list', sample: 'complete' })
  assert.equal(complete.pending?.kind, 'class-list')
  assert.equal(complete.report, null)
  const state = reduce(complete, { type: 'confirm' })
  assert.equal(state.report?.rows.length, 3)
  assert.deepEqual(state.report?.warnings, [])
  assert.ok(state.report?.rows.every((row) => row.student_id.startsWith('TRAIN-') && row.crn.startsWith('TRAIN-')))
  const warning = reduce(state, { type: 'review-class-list', sample: 'warning' })
  assert.match(warning.pending!.warnings[0], /DEMO 200 D11/)
  assert.equal(reduce(warning, { type: 'cancel' }).report?.rows.length, 3)
  assert.equal(reduce(warning, { type: 'confirm' }).report?.rows.length, 2)
})

test('wrong order and malformed sample are recoverable without losing earlier work', () => {
  assert.match(reduce(initialTraining, { type: 'review-offerings' }).error!, /term first/)
  assert.match(reduce(selected(), { type: 'review-class-list', sample: 'complete' }).error!, /Offerings first/)
  const failed = reduce(offerings(), { type: 'review-class-list', sample: 'invalid' })
  assert.match(failed.error!, /Nothing was saved/)
  assert.equal(failed.offerings.length, 2)
  assert.equal(failed.report, null)
  const recovered = reduce(reduce(failed, { type: 'review-class-list', sample: 'complete' }), { type: 'confirm' })
  assert.equal(recovered.error, null)
  assert.equal(recovered.report?.rows.length, 3)
})

test('a later list claims only who is in no earlier batch; a drop stays claimed', () => {
  assert.equal(trainingStep(based()), 4)
  assert.equal(based().batches[0].rows.length, 3)
  assert.deepEqual(newRegistrations(later()).map((row) => row.student_id), ['TRAIN-STUDENT-04'])
  assert.deepEqual(droppedSinceBase(later()).map((row) => row.student_id), ['TRAIN-STUDENT-02'])
  const state = finalized()
  assert.equal(state.batches.length, 2)
  assert.equal(state.batches[0].rows.length, 3)
  assert.equal(newRegistrations(state).length, 0)
  assert.equal(reduce(state, { type: 'finalize-new' }), state) // claimed once
  assert.equal(reduce(based(), { type: 'finalize-new' }).batches.length, 1) // nothing to claim before a later list
})

test('finishing needs every tutor Submitted; reset clears all temporary state', () => {
  assert.equal(reduce(initialTraining, { type: 'finish' }).completed, false)
  assert.equal(canFinish(finalized()), false)
  assert.equal(reduce(finalized(), { type: 'finish' }).completed, false)
  const ticked = tickAll(finalized())
  assert.equal(canFinish(ticked), true)
  const untick = reduce(ticked, { type: 'toggle-submitted', batch: 0, tutor: batchTutors(ticked, ticked.batches[0])[0] })
  assert.equal(canFinish(untick), false)
  const finished = reduce(ticked, { type: 'finish' })
  assert.equal(trainingStep(finished), 6)
  assert.deepEqual(reduce(finished, { type: 'reset' }), initialTraining)
  assert.equal(trainingStep(initialTraining), 0)
})
