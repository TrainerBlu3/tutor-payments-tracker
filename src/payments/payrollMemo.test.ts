// Run: npm test
import assert from 'node:assert/strict'
import { amountFor, emailDraft, termOf, instructorMemosHtml, outlookWebLink, statementCsv, statementEmailHtml, statementEmailText } from './payrollMemo.ts'

// Same numbers as the memo payroll receives today
assert.equal(amountFor(20, 89.99), 1799.8)
assert.equal(amountFor(12, 89.99), 1079.88)

console.log('payrollMemo ok')

// Payment statements: one sheet per tutor, one cheque per payment, names escaped.
const html = instructorMemosHtml([
  { instructor: 'Tutor 3', tutorId: '300000003', intake: 'SJM', course: 'SOCI 121', startDate: '2026-09-09', students: 15, amount: amountFor(15, 89.99), kind: 'faculty',
    payment: 'Payment 1', paymentDate: 'Sep 30, 2026', paymentAt: '2026-09-30', paidOn: 'Oct 2, 2026' },
  { instructor: 'Tutor 3', tutorId: '300000003', intake: 'SJM', course: 'SOCI 111', startDate: '2026-09-09', students: 10, amount: amountFor(10, 89.99), kind: 'faculty',
    payment: 'Payment 2', paymentDate: 'Oct 20, 2026', paymentAt: '2026-10-20', paidOn: null },
  { instructor: 'O\'Brien <B>', course: 'PNUR 113', startDate: '2026-09-09', students: 2, amount: amountFor(2, 91.99), kind: 'vocational' },
], new Date(2026, 9, 6), 'Fall 2026')
assert.equal(html.match(/class="sheet"/g)?.length, 2)
assert.equal(html.match(/class="cheque"/g)?.length, 3)
assert.ok(html.includes('15 × $89.99') && !html.includes('$1,349.85') && !html.includes('Total')) // rates only: payroll does the amounts
assert.ok(html.includes('Tutor payment submitted to Payroll') && html.includes('Submission date') && !html.includes('Name:')) // the name is in the summary box only
assert.ok(!html.includes('Payment 1') && !html.includes(' owed<') && !html.includes('Pay to the order of') && html.includes('distance@example.edu'))
assert.ok(html.includes('Questions: Distance Education, ') && html.includes('<th>Term</th>') && html.includes('<td>202630</td>'))
assert.ok(html.indexOf('Sep 30, 2026') < html.indexOf('Oct 20, 2026'))
assert.ok(html.includes('O&#39;Brien &#60;B&#62;') && !html.includes('<B>'))
assert.ok(html.includes('Registration (vocational)') && html.includes('2 × $91.99'))
assert.ok(!/base list/i.test(html))
console.log('payment statements ok')

// The Excel (CSV) version: one row per course per payment, numbers as numbers, status per payment.
const rows = statementCsv([
  { instructor: 'Tutor 3', tutorId: '300000003', intake: 'SJM', course: 'SOCI 111', startDate: '2026-09-09', students: 10, amount: amountFor(10, 89.99), kind: 'faculty',
    payment: 'Payment 2', paymentDate: 'Oct 20, 2026', paymentAt: '2026-10-20', paidOn: null },
  { instructor: 'Tutor 3', tutorId: '300000003', intake: 'SJM', course: 'SOCI 121', startDate: '2026-09-09', students: 15, amount: amountFor(15, 89.99), kind: 'faculty',
    payment: 'Payment 1', paymentDate: 'Sep 30, 2026', paymentAt: '2026-09-30', paidOn: 'Oct 2, 2026' },
  { instructor: 'Tutor 1', course: 'PNUR 113', startDate: '2026-09-09', students: 2, amount: amountFor(2, 91.99), kind: 'vocational' },
]).split('\r\n')
assert.equal(rows[0], 'Tutor,Tutor ID,Payment,Date,Course,Term,Payment type,Registrations,Rate,Status')
assert.equal(rows[1], 'Tutor 1,,,,PNUR 113,202630,Registration (vocational),2,91.99,')
assert.equal(rows[2], 'Tutor 3,300000003,Payment 1,"Sep 30, 2026",SOCI 121,202630,Registration,15,89.99,"Submitted Oct 2, 2026"')
assert.equal(rows[3], 'Tutor 3,300000003,Payment 2,"Oct 20, 2026",SOCI 111,202630,Registration,10,89.99,Not submitted')
console.log('statement csv ok')

// Email drafts: Outlook-safe body (greeting by first name, payments with status, total) wrapped as an unsent .eml.
const mail = statementEmailHtml([
  { instructor: 'ASPEN, DAVID', course: 'ECON 115', startDate: '2026-09-09', students: 30, amount: amountFor(30, 89.99), kind: 'faculty',
    payment: 'Payment 1', paymentDate: 'Oct 20, 2026', paymentAt: '2026-10-20', paidOn: null },
], 'Fall 2026')
assert.ok(mail.includes('Hi David,') && mail.includes('Oct 20, 2026') && !mail.includes('Payment 1') && mail.includes('30 &times; $89.99') && !mail.includes('$2,699.70'))
const eml = emailDraft('da@example.com', 'Payment statement: Fall 2026', mail)
assert.ok(eml.startsWith('To: da@example.com\r\nSubject: =?UTF-8?B?') && eml.includes('X-Unsent: 1'))
assert.equal(Buffer.from(eml.split('\r\n\r\n')[1].replace(/\r\n/g, ''), 'base64').toString('utf8'), mail)
console.log('email drafts ok')

// Outlook on the web: plain-text body in a compose link.
const text = statementEmailText([
  { instructor: 'ASPEN, DAVID', course: 'ECON 115', startDate: '2026-09-09', students: 30, amount: amountFor(30, 89.99), kind: 'faculty',
    payment: 'Payment 1', paymentDate: 'Oct 20, 2026', paymentAt: '2026-10-20', paidOn: null },
], 'Fall 2026')
assert.ok(text.startsWith('Hi David,') && text.includes('Oct 20, 2026\n  ECON 115  Registration  30 x $89.99') && !text.includes('$2,699.70'))
const link = new URL(outlookWebLink('da@example.com', 'Payment statement: Fall 2026', text))
assert.equal(link.origin, 'https://outlook.cloud.microsoft')
assert.equal(link.searchParams.get('to'), 'da@example.com')
assert.equal(link.searchParams.get('body'), text)
console.log('outlook web links ok')

// Tutors see only this term's intake, from the course start month.
assert.deepEqual(['2026-09-09', '2027-01-05', '2027-05-04'].map((d) => termOf(d)), ['202630', '202710', '202720'])
assert.deepEqual(['2026-09-09', '2027-01-05', '2027-05-04'].map((d) => termOf(d, 'name')), ['Fall', 'Winter', 'Spring/Summer'])
assert.ok(html.includes('<th>Payment type</th>') && !html.includes('<td>SJM</td>'))
console.log('statement intake ok')

// Optional list of the students each line was paid for: collapsible on the statement (opened for printing), listed in
// emails, a Students column in Excel; absent when not provided.
const withNames = [{ instructor: 'ASPEN, DAVID', course: 'ECON 115', startDate: '2026-09-09', students: 2, amount: amountFor(2, 89.99), kind: 'faculty',
  payment: 'Payment 1', paymentDate: 'Oct 20, 2026', paymentAt: '2026-10-20', paidOn: null, learners: ['Ada Lovelace (300000001)', 'Alan Turing (300000002)'] }]
const page = instructorMemosHtml(withNames, new Date(2026, 9, 22), 'Fall 2026')
assert.ok(page.includes('<summary>2 registrations paid for</summary>') && page.includes('<li>Ada Lovelace (300000001)</li>') && page.includes("addEventListener('beforeprint'"))
assert.ok(statementEmailHtml(withNames, 'Fall 2026').includes('Ada Lovelace (300000001), Alan Turing (300000002)'))
assert.ok(statementEmailText(withNames, 'Fall 2026').includes('\n    Ada Lovelace (300000001), Alan Turing (300000002)'))
assert.ok(statementCsv(withNames).split('\r\n')[0].endsWith(',Students') && statementCsv(withNames).includes('Ada Lovelace (300000001); Alan Turing (300000002)'))
assert.ok(!instructorMemosHtml(withNames.map((l) => ({ ...l, learners: undefined })), new Date(), 'Fall 2026').includes('<details>'))
console.log('student lists ok')

// The email's opening line, by what the email covers.
assert.ok(statementEmailText(withNames, 'Fall 2026').includes('Please find below the summary of your registration tutor payments for Fall 2026 Distance Education courses, which have been submitted to Payroll.'))
assert.ok(statementEmailHtml(withNames.map((l) => ({ ...l, kind: 'completion' })), 'Fall 2026').includes('summary of your completion tutor payments for Fall 2026 Distance Education courses'))
console.log('email intro ok')
