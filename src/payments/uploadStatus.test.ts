import assert from 'node:assert/strict'
import { test } from 'node:test'
import { uploadStatus } from './uploadStatus.ts'

const status = (o: { offerings?: Record<string, number>; listTerms?: string[]; selected?: string | null; latestList?: string | null }) =>
  uploadStatus({ offerings: {}, listTerms: [], selected: null, latestList: null, termName: (t) => ({ '202630': 'Fall 2026', '202710': 'Winter 2027' })[t] ?? t, when: (d) => d, ...o })

test('a brand new app asks for Course offerings first', () => {
  assert.deepEqual(status({}), {
    offerings: { state: 'next', text: 'Upload this first' },
    classList: { state: 'waiting', text: 'After Course offerings' },
  })
})

test('step 1 done shows at once, even though no term exists yet', () => {
  assert.deepEqual(status({ offerings: { 202630: 59 } }), {
    offerings: { state: 'done', text: '59 courses for Fall 2026' },
    classList: { state: 'next', text: 'Upload next for Fall 2026' },
  })
})

test('a term with both reports shows both as done, and one course is singular', () => {
  const both = status({ offerings: { 202630: 1 }, listTerms: ['202630'], selected: '202630', latestList: 'Oct 15' })
  assert.deepEqual(both, {
    offerings: { state: 'done', text: '1 course' },
    classList: { state: 'done', text: 'Oct 15' },
  })
})

test('offerings for a newer term move the next step to that term', () => {
  const next = status({ offerings: { 202630: 59, 202710: 60 }, listTerms: ['202630'], selected: '202630', latestList: 'Oct 15' })
  assert.deepEqual(next, {
    offerings: { state: 'done', text: '60 courses for Winter 2027' },
    classList: { state: 'next', text: 'Upload next for Winter 2027' },
  })
})

test('an older term that never got a class list does not take over', () => {
  const older = status({ offerings: { 202510: 40, 202630: 59 }, listTerms: ['202630'], selected: '202630', latestList: 'Oct 15' })
  assert.equal(older.offerings.text, '59 courses')
  assert.equal(older.classList.state, 'done')
})

test('a term uploaded before this rule, with lists but no offerings, asks for the offerings', () => {
  const old = status({ listTerms: ['202630'], selected: '202630', latestList: 'Oct 15' })
  assert.deepEqual(old.offerings, { state: 'next', text: 'Upload this first for Fall 2026' })
  assert.equal(old.classList.state, 'done')
})
