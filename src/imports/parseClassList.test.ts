// Run: npm test
import assert from 'node:assert/strict'
import { classListWarnings, parseAsOf, parseClassList } from './parseClassList.ts'

assert.equal(parseAsOf('Multi-Class List (Data as of 14-Oct-2026 07:03:51 AM)'), '2026-10-14T07:03:51')
assert.equal(parseAsOf('(Data as of 1-Sep-2026 12:05:00 PM)'), '2026-09-01T12:05:00')
assert.equal(parseAsOf('(Data as of 1-Sep-2026 12:05:00 AM)'), '2026-09-01T00:05:00')

const { asOf, rows } = parseClassList([
  ['Student Reporting - Multi-Class List (Data as of 14-Oct-2026 07:03:51 AM)'],
  ['Term = 202630'],
  [],
  ['Term', 'Subj', 'Number', 'Course Title', 'Section', 'CRN', 'Student ID', 'First Name', 'Last Name', 'Email', 'Final Grade', 'Start Date', 'End Date'],
  ['202630', 'ENGL', '100', 'University Writing', 'D11', '31007', '300900007', 'Ada', 'Lovelace', 'ada@example.com', '88', new Date('2026-09-09T00:00Z'), new Date('2026-12-08T00:00Z')],
  ['202630', 'ENGL', '100', 'University Writing', 'D11', '31007', '', 'No', 'ID'],
])
assert.equal(asOf, '2026-10-14T07:03:51')
assert.deepEqual(rows, [{
  term: '202630', crn: '31007', subject: 'ENGL', number: '100', title: 'University Writing', section: 'D11',
  student_id: '300900007', first_name: 'Ada', last_name: 'Lovelace', email: 'ada@example.com', start_date: '2026-09-09', end_date: '2026-12-08',
  vocational: false, completed: true, registration_code: '',
}])

// "Tutor payments" layout: one Name column, no dates, vocational tag, waitlisted students skipped
const tutor = parseClassList([
  ['Multi-Class List - Tutor payments (Data as of 14-Oct-2026 07:03:51 AM)'],
  [],
  ['Term', 'Subj', 'Number', 'Course Title', 'Section', 'CRN', 'Student ID', 'Name', 'Email', 'Wait List', 'Course Attributes Description'],
  ['202620', 'PNUR', '113', 'Human Anatomy', 'D11', '20577', '300900008', 'Hopper, Grace', 'g@example.com', '', 'Practical Nursing; Voc Health'],
  ['202620', 'PNUR', '113', 'Human Anatomy', 'D11', '20577', '300900009', 'Turing, Alan', 'a@example.com', 'WL', 'Practical Nursing; Voc Health'],
  ['202620', 'ENGL', '100', 'University Writing', 'D11', '20200', '300900010', 'Knuth, Donald', 'd@example.com', '', 'English; Arts; Humanities'],
]).rows
assert.deepEqual(tutor.map((r) => [r.student_id, r.first_name, r.last_name, r.start_date, r.vocational]),
  [['300900008', 'Grace', 'Hopper', null, true], ['300900010', 'Donald', 'Knuth', null, false]])
assert.ok(!('final_grade' in rows[0]))
// Completed = a numeric Final Grade above 0; W, SD, blank and 0 don't count
const graded = parseClassList([
  ['(Data as of 14-Oct-2026 07:03:51 AM)'],
  ['Term', 'CRN', 'Student ID', 'Final Grade', 'Start Date'],
  ...['88', '0', 'W', 'SD', '', '0.5'].map((g, i) => ['202630', '1', `s${i}`, g, '2026-09-09']),
])
assert.equal(graded.hasGrades, true)
assert.deepEqual(graded.rows.map((r) => r.completed), [true, false, false, false, false, true])
assert.equal(parseClassList([['(Data as of 1-Sep-2026 12:05:00 PM)'], ['Term', 'CRN', 'Student ID']]).hasGrades, false)
assert.throws(() => parseClassList([['Some other report']]), /Data as of/)
console.log('parseClassList ok')

// A report dated in the future, or rows from a term that hasn't started, are refused.
assert.throws(() => parseClassList([['(Data as of 1-Sep-2099 12:05:00 PM)'], ['Term', 'CRN', 'Student ID']]), /can't be right/)
assert.throws(() => parseClassList([['(Data as of 1-Sep-2026 12:05:00 PM)'], ['Term', 'CRN', 'Student ID'], ['202930', '1', 's1']]), /CRN 1, student s1: term 202930/)
console.log('class list term checks ok')

// Pre-upload warnings.
const base = { asOf: '2026-10-15T11:25:01', terms: ['202630'], selectedTerm: '202630', registered: 1000, missing: [],
  latest: { as_of: '2026-10-14T18:00:00Z', enrolments: 1050, label: 'Oct 14' } }
assert.deepEqual(classListWarnings(base), [])
assert.match(classListWarnings({ ...base, selectedTerm: '202710' })[0], /page is showing 202710/)
assert.match(classListWarnings({ ...base, asOf: '2026-10-01T09:00:00' })[0], /older than the newest/)
assert.match(classListWarnings({ ...base, registered: 900 })[0], /150 fewer \(−14%\)/)
assert.match(classListWarnings({ ...base, missing: ['ENGL 100 D11'] })[0], /1 DE course has no registrations in this file: ENGL 100 D11/)
console.log('class list warnings ok')
assert.match(classListWarnings({ ...base, asOf: '2026-10-14T18:00:00Z' })[0], /already uploaded/)
console.log('duplicate warning ok')
