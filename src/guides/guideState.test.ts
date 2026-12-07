import assert from 'node:assert/strict'
import { test } from 'node:test'
import { idleGuide, nextStep, previousStep, resumeGuide, startGuide, visitTab } from './guideState.ts'
import { generalGuide, otherGuides } from './registry.ts'

test('Next walks the five tabs in screen order and completes on the last', () => {
  let state = startGuide()
  for (const { tab } of generalGuide.steps) {
    assert.equal(generalGuide.steps[state.step].tab, tab)
    assert.equal(visitTab(state, tab).step, state.step) // the tab Next just opened changes nothing
    state = nextStep(state)
  }
  assert.equal(state.status, 'completed')
})

test('a correct direct click advances without an extra Next click', () => {
  const state = visitTab(startGuide(), 'courses')
  assert.equal(state.step, 1)
  assert.equal(state.detour, null)
})

test('detours preserve the route and block Next until resumed', () => {
  let state = visitTab(startGuide(), 'activity')
  assert.equal(state.step, 0)
  assert.equal(state.detour, 'activity')
  assert.equal(state.familiarDetour, false)
  assert.equal(nextStep(state), state)
  state = visitTab(state, 'statistics')
  state = visitTab(state, 'activity')
  assert.equal(state.familiarDetour, true)
  assert.equal(resumeGuide(state).detour, null)
  assert.equal(resumeGuide(state).step, 0)
  assert.equal(visitTab(state, 'payments').detour, null) // going back by hand also clears it
})

test('Back clears a detour and stops at the first step', () => {
  const state = previousStep(visitTab(visitTab(startGuide(), 'courses'), 'activity'))
  assert.equal(state.step, 0)
  assert.equal(state.detour, null)
  assert.equal(previousStep(state), state)
  assert.equal(visitTab(idleGuide, 'activity'), idleGuide)
})

test('the catalog has a guide for every other part of the app', () => {
  assert.deepEqual(otherGuides.map((guide) => guide.id), ['courses', 'statistics', 'compare', 'activity', 'settings'])
})
