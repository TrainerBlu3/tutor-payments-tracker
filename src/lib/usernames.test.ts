// Run: npm test
import assert from 'node:assert/strict'
import { accountLabel, isUsername, loginEmail, resolveLogin } from './usernames.ts'

assert.equal(loginEmail(' JSmith '), 'jsmith@staff.invalid')
assert.equal(loginEmail('Matt@Example.com'), 'matt@example.com')
assert.equal(isUsername('jsmith@staff.invalid'), true)
assert.equal(isUsername('matt@example.com'), false)
assert.equal(accountLabel('jsmith@staff.invalid'), 'jsmith')
assert.equal(accountLabel('matt@example.com'), 'matt@example.com')
console.log('usernames ok')

const lookup = async (u: string) => (u === 'jsmith' ? 'jane.smith@example.edu' : null)
assert.equal(await resolveLogin('JSmith', lookup), 'jane.smith@example.edu') // username with an email linked
assert.equal(await resolveLogin('newbie', lookup), 'newbie@staff.invalid')       // username-only account
assert.equal(await resolveLogin('Jane.Smith@example.edu', lookup), 'jane.smith@example.edu')
console.log('resolveLogin ok')
