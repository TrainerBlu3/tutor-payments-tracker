// Run: npm test
import assert from 'node:assert/strict'
import { parseOfferings } from './parseOfferings.ts'

const rows = [
  ['Student Reporting - Course Summary'],
  ['Term = 202630'],
  [],
  ['Term', 'Course Status', 'CRN', 'Subj', 'Course', 'Section', 'Instructor', 'Start Date', 'End Date', 'Enrolled', 'Dept'],
  ['202630', 'A', '31007', 'ENGL', '100 - University Writing', 'D11', 'Willow, Timothy', new Date('2026-09-09T00:00Z'), new Date('2026-12-08T00:00Z'), 19, '6113'],
  ['202630', 'A', '', 'ENGL', 'no CRN', 'D12'],
]
assert.deepEqual(parseOfferings(rows), [{
  term: '202630', crn: '31007', subject: 'ENGL', course: '100 - University Writing', section: 'D11',
  instructor: 'Willow, Timothy', dept: '6113', start_date: '2026-09-09', end_date: '2026-12-08', registrar_enrolled: 19,
}])
assert.throws(() => parseOfferings([['Name', 'Email']]), /header row/)
console.log('parseOfferings ok')

// Faulty years and dates are refused, naming the row.
import { termProblem } from './parseOfferings.ts'
const bad = (term: string, start: string, end: string) => [...rows.slice(0, 4), ['' + term, 'A', '31009', 'ENGL', '100', 'D11', 'X', start, end, 1, '6113']]
assert.throws(() => parseOfferings(bad('202630', '2025-09-09', '2025-12-08')), /CRN 31009: term 202630 but the course starts 2025-09-09/)
assert.throws(() => parseOfferings(bad('20263', '2026-09-09', '2026-12-08')), /isn't a Banner term/)
assert.throws(() => parseOfferings(bad('202630', '2026-09-09', '2026-08-01')), /before it starts/)
assert.throws(() => parseOfferings(bad('202630', '2026-09-09', '2028-09-01')), /over a year/)
assert.equal(termProblem('202710', '2027-01-04', '2027-04-20'), '')
assert.equal(termProblem('202720', '2027-05-03', '2027-08-15'), '')
assert.equal(termProblem('203030', null, null, '2026-10-14T07:00:00'), 'term 203030 is over 6 months after the report date')
console.log('term checks ok')
assert.throws(() => parseOfferings([['Term', 'CRN', 'Student ID', 'Start Date', 'End Date']]), /looks like a class list/)
console.log('offerings refuses class lists ok')
