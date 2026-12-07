// Run: npm test
import assert from 'node:assert/strict'
import { parsePayrollMemo } from './parsePayrollMemo.ts'

const rows = parsePayrollMemo(`TUTOR NAME\tID\tCOURSE\tINTAKE\tSEPT
CEDAR, HANNAH\t300900006\tSOCI 111\tSJM\t39
 \t \tSOCI 121\tSJM\t13
PINE, BRYAN\t300900004\tSTATS 121\tSJM\t38
HOLLY, LAURA\t300900005\tSOCW200A\tSJM\t11
WILLOW, TIMOTHY\t300900002\tENGL 100 d11\tSJM\t20
 \t \tTOTAL\t\t121`)
assert.deepEqual(rows.map((r) => [r.instructor, r.tutor_id, r.subject, r.number, r.section, r.intake, r.count]), [
  ['CEDAR, HANNAH', '300900006', 'SOCI', '111', '', 'SJM', 39],
  ['CEDAR, HANNAH', '300900006', 'SOCI', '121', '', 'SJM', 13],
  ['PINE, BRYAN', '300900004', 'STAT', '121', '', 'SJM', 38],
  ['HOLLY, LAURA', '300900005', 'SOCW', '200A', '', 'SJM', 11],
  ['WILLOW, TIMOTHY', '300900002', 'ENGL', '100', 'D11', 'SJM', 20],
])
console.log('parsePayrollMemo ok')
