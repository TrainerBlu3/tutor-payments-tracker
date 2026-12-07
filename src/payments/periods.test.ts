// Run: npm test
import assert from 'node:assert/strict'
import { groupByPeriod, memoRows, periodOf } from './periods.ts'

// 14-day periods from the anchor (base list day): Oct 20–Nov 2, Nov 3–16, …
assert.deepEqual(periodOf('2026-10-20', '2026-10-20'), { index: 0, start: '2026-10-20', end: '2026-11-02' })
assert.deepEqual(periodOf('2026-11-02', '2026-10-20'), { index: 0, start: '2026-10-20', end: '2026-11-02' })
assert.deepEqual(periodOf('2026-11-03', '2026-10-20'), { index: 1, start: '2026-11-03', end: '2026-11-16' })
assert.deepEqual(periodOf('2026-12-31', '2026-10-20').start, '2026-12-29') // across months and the DST change
// A manual start later than some payments: those fall in earlier periods, not lost.
assert.deepEqual(periodOf('2026-10-15', '2026-10-27'), { index: -1, start: '2026-10-13', end: '2026-10-26' })

// Payments grouped per period, newest period first; two payments in one period stay together.
const runs = [
  { id: 'base', created_at: '2026-10-20T18:05:00Z' },
  { id: 'new1', created_at: '2026-10-29T17:00:00Z' },
  { id: 'new2', created_at: '2026-11-05T17:00:00Z' },
  { id: 'done', created_at: '2026-11-12T17:00:00Z' },
]
const g = groupByPeriod(runs, '2026-10-20')
assert.deepEqual(g.map((x) => [x.period.start, x.runs.map((r) => r.id)]), [['2026-11-03', ['new2', 'done']], ['2026-10-20', ['base', 'new1']]])

// What a pay-period memo asks Payroll for: base list courses with an "already paid" count are out, everything else is in.
const lines = [{ crn: 'paid' }, { crn: 'not-in-memo' }, { crn: 'zero' }]
const counts = { paid: 31, zero: 0 }
assert.deepEqual(memoRows({ kind: 'base' }, lines, counts).map((l) => l.crn), ['not-in-memo', 'zero']) // nothing paid yet for these two
assert.deepEqual(memoRows({ kind: 'new_learners' }, lines, counts), lines) // later batches were never paid outside the app
assert.deepEqual(memoRows({ kind: 'completion' }, lines, counts), lines)
assert.deepEqual(memoRows({ kind: 'base' }, lines, {}), lines) // a normal term keeps its base list
console.log('periods ok')
