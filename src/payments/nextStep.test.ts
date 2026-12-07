import assert from 'node:assert/strict'
import { test } from 'node:test'
import { nextStep } from './nextStep.ts'

const term = { hasCourses: true, hasBase: true, paidOutside: false, archived: false, due: 0, completions: 0, baseNotSubmitted: 0, notSubmitted: 0 }

test('before the base list: nothing without courses, then waiting, then ready', () => {
  assert.equal(nextStep({ ...term, hasBase: false, hasCourses: false }), null)
  assert.equal(nextStep({ ...term, hasBase: false }).text, 'Waiting for the baseline date')
  assert.deepEqual(nextStep({ ...term, hasBase: false, due: 1 }), { text: '1 registration ready for the base list', tab: 'base', action: 'Review' })
})

test('batch 1 already paid outside the app comes first, and points at marking, not at Payroll', () => {
  const step = nextStep({ ...term, paidOutside: true, baseNotSubmitted: 3, notSubmitted: 4, due: 2 })
  assert.match(step.text, /already paid outside the app\. Mark 3 tutors Submitted/)
  assert.equal(step.tab, 'base')
})

test('a batch waiting to go to Payroll comes before new work', () => {
  assert.equal(nextStep({ ...term, notSubmitted: 1, due: 5, completions: 2 }).tab, 'memo')
  assert.equal(nextStep({ ...term, due: 5, completions: 2 }).tab, 'new')
  assert.equal(nextStep({ ...term, completions: 2 }).tab, 'completions')
  assert.equal(nextStep(term).text, 'All caught up')
})

test('an archived term never suggests new registrations, but completions stay open', () => {
  assert.equal(nextStep({ ...term, archived: true, due: 5 }), null)
  assert.equal(nextStep({ ...term, archived: true, hasBase: false, due: 5 }), null)
  assert.equal(nextStep({ ...term, archived: true, due: 5, completions: 1 }).tab, 'completions')
})
