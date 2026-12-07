import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { paymentsSteps } from './paymentsGuide.ts'
import { guideSteps, stepText, topicGuides } from './topicGuides.ts'

const step = (title: string) => paymentsSteps.find((s) => s.title === title)!
const prepared = { hasTerm: true, hasBase: true, archived: false, paidOutside: false }
const fresh = { hasTerm: false, hasBase: false, archived: false, paidOutside: false }

test('late-registration steps appear only in a term first paid outside the app', () => {
  const titles = (context: typeof fresh) => guideSteps(topicGuides.payments, context).map((s) => s.title)
  for (const normal of [fresh, prepared]) {
    assert.equal(titles(normal).length, 14)
    assert.ok(!titles(normal).includes('Late registrations'))
    assert.ok(!titles(normal).includes('Batch 1 is already paid'))
  }
  // Before the base list: tick the late ones, right after the step that explains the base list.
  const before = titles({ ...fresh, hasTerm: true, paidOutside: true })
  assert.equal(before.length, 16)
  assert.deepEqual(before.slice(before.indexOf('Set the base list'), before.indexOf('New registrations')), ['Set the base list', 'Late registrations', 'Batch 1 is already paid'])
  // After it the ticking panel is gone, but batch 1 still must not go to Payroll again.
  const after = titles({ ...prepared, paidOutside: true })
  assert.equal(after.length, 15)
  assert.ok(!after.includes('Late registrations'))
  assert.ok(after.includes('Batch 1 is already paid'))
})

test('guide adapts to empty, already prepared and archived terms without requesting writes', () => {
  assert.match(stepText(step('Choose the term'), fresh, true), /appears after the first class list/)
  assert.match(stepText(step('Baseline date'), prepared, false), /locked/)
  assert.match(stepText(step('Set the base list'), prepared, false), /already set/)
  assert.match(stepText(step('New registrations'), { ...prepared, archived: true }, false), /archived/)
  assert.match(stepText(step('Baseline date'), fresh, false), /day 18/)
})

test('a missing control never reads like an error', () => {
  for (const guide of Object.values(topicGuides)) for (const s of guide.steps) {
    assert.doesNotMatch(stepText(s, fresh, true), /not visible|unavailable|try again/i, `${guide.id}: ${s.title}`)
  }
})

test('every step points at a data-guide anchor that exists in the app', () => {
  const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)])
  const source = walk('src').filter((f) => f.endsWith('.tsx') && !f.includes('guides')).map((f) => readFileSync(f, 'utf8')).join('\n')
  for (const guide of Object.values(topicGuides)) for (const s of guide.steps) {
    assert.ok(source.includes(`'${s.anchor}'`) || source.includes(`"${s.anchor}"`), `${guide.id}: no anchor ${s.anchor}`)
  }
})
