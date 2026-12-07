// Run: npm test
import assert from 'node:assert/strict'
import { parseCourses } from './parseCourses.ts'

assert.deepEqual(
  parseCourses(`https://example-test.brightspace.com/d2l/home/15296 COSC 111 Intro
https://x.brightspace.com/d2l/lms/grades/index.d2l?ou=20001
  30002, 101 Lab
not a course
https://x.brightspace.com/d2l/home
30002 Renamed`),
  [
    { org_unit_id: 15296, name: 'COSC 111 Intro' },
    { org_unit_id: 20001, name: '' },
    { org_unit_id: 30002, name: 'Renamed' },
  ],
)
console.log('parseCourses ok')
