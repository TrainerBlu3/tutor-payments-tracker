// Run: npm test
import assert from 'node:assert/strict'
import { emailFor, nameKey, parseTutorEmails } from './parseTutorEmails.ts'

// Payroll memo, Course Summary and the office's list all meet on one key.
assert.equal(nameKey('ASPEN, DAVID'), 'aspen, david')
assert.equal(nameKey('David Aspen'), 'aspen, david')
assert.equal(nameKey('  Aspen ,  David '), 'aspen, david')
assert.equal(nameKey('Mary Ann Smith'), 'smith, mary ann')
assert.equal(nameKey('Cher'), 'cher')

const { tutors, skipped } = parseTutorEmails([
  ['Name', 'Email'],
  ['David Aspen', 'DA@Example.com'],
  ['Willow, Timothy', 'tw@example.com'],
  ['No Address', ''],
  [],
])
assert.deepEqual(tutors, [
  { name_key: 'aspen, david', name: 'David Aspen', email: 'da@example.com' },
  { name_key: 'willow, timothy', name: 'Willow, Timothy', email: 'tw@example.com' },
])
assert.deepEqual(skipped, ['No Address'])
console.log('parseTutorEmails ok')

// Matching a payment's instructor to the list, nicknames included; ambiguous or absent gives no address.
const list = [
  { name_key: 'hazel, joseph', email: 'jh@example.com' }, { name_key: 'willow, tim', email: 'tw@example.com' },
  { name_key: 'lee, jane', email: 'jl@example.com' }, { name_key: 'lee, john', email: 'jo@example.com' },
]
assert.equal(emailFor('HAZEL, JOE', list), 'jh@example.com')
assert.equal(emailFor('Willow, Timothy', list), 'tw@example.com')
assert.equal(emailFor('LARCH, JAMES', list), undefined) // two J. Lees: don't guess
assert.equal(emailFor('KAURI, DAVID', list), undefined)
console.log('emailFor ok')
