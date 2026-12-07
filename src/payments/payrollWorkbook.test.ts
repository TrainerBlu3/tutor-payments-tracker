// Run: npm test
import assert from 'node:assert/strict'
import writeXlsxFile from 'write-excel-file/node'
import { amountFor } from './payrollMemo.ts'
import { ACCOUNT_NO, printLayout, payrollSheets, type WorkbookLine } from './payrollWorkbook.ts'

const line = (instructor: string, course: string, students: number, kind: string, rate: number, extra: Partial<WorkbookLine> = {}): WorkbookLine =>
  ({ instructor, tutorId: '300000001', intake: 'SJM', course, startDate: '2026-09-09', students, amount: amountFor(students, rate), kind, rate, ...extra })
const lines = [
  line('WILLOW, TIMOTHY', 'ENGL 100', 20, 'faculty', 89.99, { section: 'D11' }),
  line('WILLOW, TIMOTHY', 'ENGL 100', 19, 'faculty', 89.99, { section: 'D12' }),
  line('ASPEN, DAVID', 'ECON 115', 31, 'faculty', 89.99),
  line('ASPEN, DAVID', 'ECON 115', 12, 'completion', 69.99),
  line('MAPLE, ALANA', 'PNUR 113', 8, 'vocational', 91.99),
]
const sheets = payrollSheets(lines, new Date(2026, 9, 6))
assert.deepEqual(sheets.map((s) => s.sheet), ['Faculty', 'Vocational', 'Summary'])

const fac = sheets[0].data
// Payroll's exact layout: titles in rows 2-5, headers in row 7 (A-J), courses from row 8.
assert.deepEqual([1, 2, 3, 4].map((i) => fac[i][0]?.value), ['TO: PAYROLL DEPARTMENT', 'FROM: DISTANCE EDUCATION', 'FACULTY October 6, 2026', 'SEPTEMBER 2026 STARTS'])
assert.deepEqual(fac[6].map((c) => c?.value), ['TUTOR NAME', 'ID', 'COURSE', 'INTAKE', 'RET', 'SEPT', 'START', 'SEPT', 'COMPL', 'TOTAL'])
// Aspen: registration and completion on one row (row 8), live formulas, his TOTAL in J covers both; ID as a number.
assert.deepEqual(fac[7].map((c) => c?.value), ['ASPEN, DAVID', 300000001, 'ECON 115', 'SJM', undefined, 31, 'F8*89.99', 12, 'H8*69.99', 'SUM(G8:G8)+SUM(I8:I8)'])
// Willow teaches two sections: they're named, and his total is on his last row.
assert.deepEqual([fac[8][2]?.value, fac[9][2]?.value], ['ENGL 100 D11', 'ENGL 100 D12'])
assert.equal(fac[8][9]?.value, undefined)
assert.equal(fac[9][9]?.value, 'SUM(G9:G10)+SUM(I9:I10)')
// A blank row, then the Account No. row with the totals (count in F, grand total in J).
assert.deepEqual(fac.at(-2), [])
assert.equal(fac.at(-1)![0]?.value, `Account No.  ${ACCOUNT_NO}`)
assert.deepEqual([fac.at(-1)![5]?.value, fac.at(-1)![9]?.value], ['SUM(F8:F10)', 'SUM(J8:J10)'])
// RET is hidden; with completions present the completion pair shows.
assert.deepEqual(sheets[0].columns.map((c) => c.width > 1), [true, true, true, true, false, true, true, true, true, true])
// Vocational uses its own rate; the summary has every tutor's grand total.
assert.equal(sheets[1].data[7][6]?.value, 'F8*91.99')
assert.deepEqual(sheets[1].columns.map((c) => c.width > 1), [true, true, true, true, false, true, true, false, false, true]) // no completions: hidden like payroll's
const sum = sheets[2].data
assert.deepEqual(sum.slice(6, 9).map((r) => r[0]?.value), ['ASPEN, DAVID', 'MAPLE, ALANA', 'WILLOW, TIMOTHY'])
assert.deepEqual(sum[6].slice(2, 7).map((c) => c?.value), [31, 2789.69, 12, 839.88, 'D7+F7'])

// Two payments in one pay period for the same course add up on one row (counts and the summary amounts).
const merged = payrollSheets([line('ASPEN, DAVID', 'ECON 115', 31, 'faculty', 89.99), line('ASPEN, DAVID', 'ECON 115', 2, 'faculty', 89.99)], new Date(2026, 10, 2))
assert.equal(merged[0].data.length, 10) // titles, header, ONE course row, blank, totals
assert.equal(merged[0].data[7][5]?.value, 33)
assert.equal(merged.at(-1)!.data[6][3]?.value, amountFor(33, 89.99))

// And it really writes as an .xlsx.
const buffer = await writeXlsxFile(sheets as never, { features: [printLayout] } as never).toBuffer()
assert.equal(buffer.subarray(0, 2).toString(), 'PK')
const { unzipSync, strFromU8 } = await import('fflate').catch(() => ({ unzipSync: null, strFromU8: null }) as never)
if (unzipSync) assert.match(strFromU8(unzipSync(new Uint8Array(buffer))['xl/worksheets/sheet1.xml']), /<col min="5" max="5" width="0"[^>]*hidden="1"/) // RET really hidden
if (process.argv[2]) await writeXlsxFile(sheets as never, { features: [printLayout] } as never).toFile(process.argv[2]) // optional: save a sample to look at
console.log('payroll workbook ok')
