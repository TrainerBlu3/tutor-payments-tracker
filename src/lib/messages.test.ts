// Run: npm test
import assert from 'node:assert/strict'
import { wording } from './messages.ts'

// Database messages follow the office's naming.
assert.equal(wording('no new students to pay for'), 'no new registrations to claim')
assert.equal(wording('an instructor in this payment is already marked paid'), 'a tutor in this payment is already marked submitted')
assert.equal(wording('Unknown instructor'), 'Unknown tutor')
assert.equal(wording('new-learner payments already follow this base list'), 'later Payroll batches already follow this base list')
assert.equal(wording('Instructors and 3 learners'), 'Tutors and 3 registrations')
console.log('wording ok')
