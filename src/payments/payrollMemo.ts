import Papa from 'papaparse'
import { BRAND, shades } from '../lib/brand.ts'

// One course line of a payment: who teaches it, the course, how many registrations or completions, and the amount.
// ID and INTAKE come from the tutor directory (blank if a course has none).
export type MemoLine = { instructor: string; tutorId?: string | null; intake?: string | null; course: string; startDate: string; students: number; amount: number }

// The term a course belongs to, from its start month: Banner's code (Sept 2026 → 202630, Jan 2027 → 202710,
// May 2027 → 202720) or its name (Fall / Winter / Spring/Summer). Tutors see this instead of the intakes a course runs
// ("SJM"); payroll's memo keeps the intake.
export function termOf(startDate: string, as: 'code' | 'name' = 'code') {
  const m = Number(startDate.slice(5, 7)), y = startDate.slice(0, 4)
  const [code, name] = m >= 8 ? ['30', 'Fall'] : m >= 4 ? ['20', 'Spring/Summer'] : ['10', 'Winter']
  return as === 'code' ? `${y}${code}` : name
}

const money = (n: number) => '$' + n.toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

// Cents-exact: rate × count, rounded once.
export const amountFor = (students: number, rate: number) => Math.round(students * rate * 100) / 100

// Tutor payment statements as one printable HTML page, one sheet per instructor. Each payment is drawn like a cheque
// (number, date, amount, paid or not) with its courses as the stub underneath. Pay only: no learner names.
// Styled with the app palette: Cherry/Cabernet/Charcoal/Lake colours; Poppins (Modern Era's Google alternative)
// and Noto Serif (Alverata's), falling back to Avenir Next / Cambria when offline. No logo until College Relations
// supplies the approved file (the guide forbids recreating it).
// `payment` is the cheque label ("Payment 2"); `paidOn` is the date it was marked paid, null if unpaid, undefined if unknown.
// `learners`: the students that course line was paid for ("Name (ID)"), listed when the office chooses to.
export type StatementLine = MemoLine & { kind?: string; payment?: string; paymentDate?: string; paymentAt?: string; paidOn?: string | null; learners?: string[] }

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
const isCompletion = (kind?: string) => !!kind?.startsWith('completion')
// The email's opening line: "Please find below the summary of your registration tutor payments for Fall 2026 Distance
// Education courses, which have been submitted to Payroll." ("completion", or both, when the email covers those).
const intro = (lines: StatementLine[], title: string) => {
  const reg = lines.some((l) => !isCompletion(l.kind)), comp = lines.some((l) => isCompletion(l.kind))
  return `Please find below the summary of your ${reg && comp ? 'registration and completion' : comp ? 'completion' : 'registration'} tutor payments for ${title} Distance Education courses, which have been submitted to Payroll.`
}
const KIND_LABEL: Record<string, string> = {
  faculty: 'Registration', vocational: 'Registration (vocational)', completion: 'Completion', completion_vocational: 'Completion (vocational)',
}
// Fee types get their own brand colour: registration Lake, vocational Sunset, completion Lavender, vocational completion Peach.
const FEE_COLOUR: Record<string, string> = { faculty: BRAND.lake, vocational: BRAND.sunset, completion: BRAND.lavender, completion_vocational: BRAND.peach }
const feeCss = (on: boolean, accent: string) => Object.entries(FEE_COLOUR)
  .map(([k, hex]) => `.fee-${k} { background: ${shades(on ? hex : accent)[0]}; color: ${shades(on ? hex : accent)[9]}; }`).join('\n  ')
// Look options from Settings: one accent colour for the whole statement, and whether fee types get their own colours.
export type StatementStyle = { accent?: string; feeColours?: boolean; term?: 'code' | 'name' }

export function instructorMemosHtml(lines: StatementLine[], date: Date, title: string, style: StatementStyle = {}) {
  const accent = style.accent ?? BRAND.cherry
  const ink = shades(accent)[9] // headings: a dark shade of the accent, readable whatever colour is picked
  const day = date.toLocaleDateString('en-CA', { month: 'long', day: 'numeric', year: 'numeric' })
  const names = [...new Set(lines.map((l) => l.instructor))].sort((a, b) => a.localeCompare(b))
  const sheets = names.map((name) => {
    const mine = lines.filter((l) => l.instructor === name)
    const first = mine.find((l) => l.tutorId) ?? mine[0]
    const keys = [...new Set(mine.map((l) => `${l.paymentAt ?? ''}|${l.payment ?? 'Payment'}`))].sort()
    const cheques = keys.map((key) => {
      const ls = mine.filter((l) => `${l.paymentAt ?? ''}|${l.payment ?? 'Payment'}` === key).sort((a, b) => a.course.localeCompare(b.course))
      const p = ls[0]
      const stub = ls.map((l) => `<tr><td>${esc(l.course)}</td><td>${esc(termOf(l.startDate, style.term))}</td><td><span class="fee fee-${esc(l.kind ?? 'faculty')}">${esc(KIND_LABEL[l.kind ?? ''] ?? 'Registration')}</span></td>`
        + `<td class="n">${l.students} × ${money(l.students ? l.amount / l.students : 0)}</td></tr>`
        + (l.learners?.length ? `<tr class="who"><td colspan="4"><details><summary>${l.learners.length} ${isCompletion(l.kind) ? 'completion' : 'registration'}${l.learners.length === 1 ? '' : 's'} paid for</summary>`
          + `<ol>${l.learners.map((n) => `<li>${esc(n)}</li>`).join('')}</ol></details></td></tr>` : '')).join('')
      return `<div class="cheque">
    ${keys.length > 1 ? `<div class="payee"><span class="when">${esc(p.paymentDate ?? day)}</span></div>` : ''}
    <table class="stub"><thead><tr><th>Course</th><th>Term</th><th>Payment type</th><th class="n">Registrations × rate</th></tr></thead><tbody>${stub}</tbody></table>
  </div>`
    }).join('\n  ')
    // Submission date: when the latest payment here was marked submitted to payroll; today's date if it hasn't been yet.
    const latest = mine.filter((l) => (l.paymentAt ?? '') === keys.at(-1)!.split('|')[0])[0]
    const submitted = latest.paidOn && latest.paidOn !== 'yes' ? latest.paidOn : day
    return `<section class="sheet">
  <header><div><div class="org">Example College · Distance Education</div><h1>Tutor payment submitted to Payroll</h1><div class="sub serif">${esc(title)}</div></div>
  <div class="date">Submission date<br><strong>${esc(submitted)}</strong></div></header>
  <dl><div><dt>Tutor</dt><dd>${esc(name)}</dd></div><div><dt>Tutor ID</dt><dd>${esc(first.tutorId) || '—'}</dd></div></dl>
  ${cheques}
  <footer>Questions: Distance Education, <a href="mailto:distance@example.edu">distance@example.edu</a></footer>
</section>`
  }).join('\n')
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Poppins:wght@300;400;500;600;700&family=Noto+Serif:wght@400;500&display=swap" rel="stylesheet">
<style>
  :root { --accent: ${accent}; --heading: ${ink}; --charcoal: #50534C; --lake: #005F63;
    --ink: #2b2d29; --muted: #5d6059; --line: #e2e0dd; --band: #f6f4f2; --cheque: ${shades(accent)[0]}; --edge: ${shades(accent)[2]}; }
  * { box-sizing: border-box; }
  body { margin: 0; background: #e9edf1; color: var(--ink); font: 14px/1.5 Poppins, "Avenir Next", "Segoe UI", system-ui, sans-serif; font-weight: 400; }
  .serif { font-family: "Noto Serif", Cambria, Georgia, serif; }
  .bar { position: sticky; top: 0; z-index: 1; display: flex; flex-wrap: wrap; gap: 12px; align-items: center; padding: 10px 16px; background: var(--heading); color: #fff; }
  .bar button { font: inherit; font-weight: 600; padding: 6px 14px; border: 0; border-radius: 999px; background: #fff; color: var(--heading); cursor: pointer; }
  .sheet { max-width: 8.5in; margin: 24px auto; padding: 0.6in 0.7in; background: #fff; box-shadow: 0 1px 4px rgba(0,0,0,.12); }
  header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 4px solid var(--accent); padding-bottom: 14px; }
  .org { color: var(--heading); font-weight: 600; letter-spacing: .12em; text-transform: uppercase; font-size: 12px; }
  h1 { margin: 4px 0 2px; font-size: 26px; font-weight: 700; color: var(--heading); }
  .sub, .date, footer, .when { color: var(--muted); }
  .date { text-align: right; } .date strong { color: var(--ink); }
  dl { display: grid; grid-template-columns: repeat(2, 1fr); gap: 12px; margin: 20px 0; }
  footer a { color: var(--heading); }
  tr.who td { border-top: 0; padding-top: 0; } details { font-size: 12px; color: var(--charcoal); } summary { cursor: pointer; color: var(--heading); }
  details ol { columns: 2; margin: 6px 0 4px; padding-left: 22px; } @media (max-width: 640px) { details ol { columns: 1; } }
  dl div { background: var(--band); border-radius: 6px; padding: 10px 12px; }
  dt { color: var(--muted); font-size: 12px; text-transform: uppercase; letter-spacing: .04em; }
  dd { margin: 2px 0 0; font-weight: 600; font-size: 16px; color: var(--ink); }
  .cheque { border: 1px solid var(--edge); border-left: 6px solid var(--accent); border-radius: 8px; background: var(--cheque); padding: 14px 16px; margin: 0 0 16px; break-inside: avoid; }
  .top { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; }
  .no { font-weight: 700; font-size: 16px; color: var(--heading); }
  .amt { font-size: 22px; font-weight: 700; font-variant-numeric: tabular-nums; border: 1px solid var(--edge); background: #fff; border-radius: 6px; padding: 4px 12px; color: var(--ink); }
  .payee { display: flex; justify-content: space-between; flex-wrap: wrap; gap: 8px; margin: 10px 0 8px; padding-bottom: 8px; border-bottom: 1px dashed var(--edge); }
  table { width: 100%; border-collapse: collapse; }
  th { text-align: left; font-size: 11px; text-transform: uppercase; letter-spacing: .04em; color: var(--muted); padding: 4px 6px; }
  td { padding: 5px 6px; border-top: 1px solid var(--line); }
  .n { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .fee { display: inline-block; padding: 1px 8px; border-radius: 999px; font-size: 12px; font-weight: 500; white-space: nowrap; }
  ${feeCss(style.feeColours ?? true, accent)}
  dl div { border-top: 3px solid var(--accent); }
  .paid { color: var(--lake); font-weight: 600; white-space: nowrap; } .owed { color: #9a1b3c; font-weight: 600; white-space: nowrap; }
  footer { margin-top: 24px; font-size: 12px; }
  @media (max-width: 640px) { .sheet { padding: 20px 16px; margin: 12px 0; } dl { grid-template-columns: repeat(2, 1fr); } header { flex-direction: column; gap: 6px; } .date { text-align: left; } .stub th:nth-child(2), .stub td:nth-child(2) { display: none; } }
  @media print { body { background: #fff; } .bar { display: none; } .sheet { box-shadow: none; margin: 0; max-width: none; padding: 0; break-after: page; } }
</style></head>
<body>
<script>addEventListener('beforeprint', () => document.querySelectorAll('details').forEach((d) => { d.open = true }))</script>
<div class="bar"><strong>${esc(title)}</strong><button onclick="print()">Print / save as PDF</button></div>
${sheets}
</body></html>`
}

// The same statement lines as a flat table for Excel: one row per course per payment, numbers left as numbers so
// SUM, filters and PivotTables work. Status is blank for drafts.
export function statementCsv(lines: StatementLine[]) {
  const sorted = [...lines].sort((a, b) => a.instructor.localeCompare(b.instructor)
    || (a.paymentAt ?? '').localeCompare(b.paymentAt ?? '') || a.course.localeCompare(b.course))
  return Papa.unparse({
    fields: ['Tutor', 'Tutor ID', 'Payment', 'Date', 'Course', 'Term', 'Payment type', 'Registrations', 'Rate', 'Status', ...(lines.some((l) => l.learners) ? ['Students'] : [])],
    data: sorted.map((l) => [l.instructor, l.tutorId ?? '', l.payment ?? '', l.paymentDate ?? '', l.course, termOf(l.startDate),
      KIND_LABEL[l.kind ?? ''] ?? 'Registration', l.students, l.students ? Math.round((l.amount / l.students) * 100) / 100 : 0,
      l.paidOn === undefined ? '' : l.paidOn ? `Submitted ${l.paidOn}` : 'Not submitted', ...(lines.some((x) => x.learners) ? [(l.learners ?? []).join('; ')] : [])]),
  })
}

// One instructor's statement as an email body. Outlook desktop ignores most CSS, so this is plain tables with inline
// styles: a line per payment (number, date, amount, paid or not) and its courses underneath, then the total.
export function statementEmailHtml(lines: StatementLine[], title: string, style: StatementStyle = {}) {
  const accent = style.accent ?? BRAND.cherry
  const ink = shades(accent)[9]
  const name = lines[0]?.instructor ?? ''
  const first = (name.includes(',') ? name.split(',')[1] : name.split(' ')[0]).trim().toLowerCase().replace(/(^|[\s-])\S/g, (c) => c.toUpperCase())
  const cell = 'padding:4px 8px;border-top:1px solid #e2e0dd;font-size:13px'
  const keys = [...new Set(lines.map((l) => `${l.paymentAt ?? ''}|${l.payment ?? 'Payment'}`))].sort()
  const payments = keys.map((key) => {
    const ls = lines.filter((l) => `${l.paymentAt ?? ''}|${l.payment ?? 'Payment'}` === key).sort((a, b) => a.course.localeCompare(b.course))
    const p = ls[0]
    return `<tr><td colspan="4" style="padding:14px 8px 4px;border-bottom:2px solid ${accent};font-size:14px">
      <b style="color:${ink}">${esc(p.paymentDate ?? '')}</b></td></tr>`
      + ls.map((l) => `<tr><td style="${cell}">${esc(l.course)}</td><td style="${cell}">${esc(KIND_LABEL[l.kind ?? ''] ?? 'Registration')}</td>`
        + `<td style="${cell};text-align:right">${l.students} &times; ${money(l.students ? l.amount / l.students : 0)}</td></tr>`
        + (l.learners?.length ? `<tr><td colspan="3" style="padding:2px 8px 8px 20px;font-size:12px;color:#5d6059">${l.learners.map(esc).join(', ')}</td></tr>` : '')).join('')
  }).join('')
  return `<div style="font-family:Poppins,'Avenir Next','Segoe UI',Arial,sans-serif;color:#2b2d29;font-size:14px;line-height:1.5">
<p>Hi ${esc(first)},</p>
<p>${esc(intro(lines, title))}</p>
<table cellspacing="0" cellpadding="0" style="border-collapse:collapse;min-width:420px">${payments}
</table>
<p>Payroll calculates the amounts. Questions: Distance Education, distance@example.edu</p>
<p style="color:${ink}">Distance Education<br>Example College</p></div>`
}

// A draft email file (.eml) that Outlook desktop opens as a new, unsent message (X-Unsent): check it, then press Send.
export function emailDraft(to: string, subject: string, html: string) {
  const bytes = new TextEncoder().encode(html)
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  const body = btoa(bin).replace(/.{76}/g, '$&\r\n')
  const subj = `=?UTF-8?B?${btoa(String.fromCharCode(...new TextEncoder().encode(subject)))}?=`
  return [`To: ${to}`, `Subject: ${subj}`, 'X-Unsent: 1', 'MIME-Version: 1.0', 'Content-Type: text/html; charset=UTF-8',
    'Content-Transfer-Encoding: base64', '', body, ''].join('\r\n')
}

// The same statement as plain text, for Outlook on the web (its prefilled compose window takes text only).
export function statementEmailText(lines: StatementLine[], title: string) {
  const name = lines[0]?.instructor ?? ''
  const first = (name.includes(',') ? name.split(',')[1] : name.split(' ')[0]).trim().toLowerCase().replace(/(^|[\s-])\S/g, (c) => c.toUpperCase())
  const keys = [...new Set(lines.map((l) => `${l.paymentAt ?? ''}|${l.payment ?? 'Payment'}`))].sort()
  const payments = keys.map((key) => {
    const ls = lines.filter((l) => `${l.paymentAt ?? ''}|${l.payment ?? 'Payment'}` === key).sort((a, b) => a.course.localeCompare(b.course))
    const p = ls[0]
    return `${p.paymentDate ?? ''}\n`
      + ls.map((l) => `  ${l.course}  ${KIND_LABEL[l.kind ?? ''] ?? 'Registration'}  ${l.students} x ${money(l.students ? l.amount / l.students : 0)}`
        + (l.learners?.length ? `\n    ${l.learners.join(', ')}` : '')).join('\n')
  }).join('\n\n')
  return `Hi ${first},\n\n${intro(lines, title)}\n\n${payments}\n\n`
    + `Payroll calculates the amounts. Questions: Distance Education, distance@example.edu\n\nDistance Education\nExample College`
}

// Opens a new message in Outlook on the web (college Microsoft 365), already addressed and filled in. outlook.office.com
// redirects and drops the fields on some tenants; outlook.cloud.microsoft (Microsoft's current address) and outlook.office365.com keep them.
export const outlookWebLink = (to: string, subject: string, body: string) =>
  `https://outlook.cloud.microsoft/mail/deeplink/compose?to=${encodeURIComponent(to)}&subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
