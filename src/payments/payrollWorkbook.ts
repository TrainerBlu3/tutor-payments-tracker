// The payroll memo as an Excel workbook: payroll's usual memo (TO / FROM, the group and date, "SEPTEMBER 2026 STARTS";
// TUTOR NAME, ID, COURSE, INTAKE, counts, amounts, TOTAL on each tutor's last row) with live formulas so an edit in
// Excel still adds up, styled in the app palette. One sheet per group (Faculty, Vocational) and a Summary sheet at the end
// with each tutor's grand total. Registration and completion fees sit side by side on the same course row.
import { BRAND, shades } from '../lib/brand.ts'
import type { MemoLine } from './payrollMemo.ts'

export const ACCOUNT_NO = '00000-000000-0000-00000' // placeholder: the payroll account all DE tutor pay is charged to

// Two things write-excel-file can't do, added as the file is written (pass printLayout in the writer's options):
// * hide a column (a width of 0 is dropped), so hidden columns get a marker width and are flagged hidden here;
// * print setup: Letter paper, payroll's narrow margins, and every column fitted to one page wide.
const HIDDEN = 0.01
export const printLayout = {
  files: { transform: { 'xl/worksheets/sheet{id}.xml': {
    transformElementAttributes: (tag: string, attributes: Record<string, string | number>) =>
      tag === 'col' && Number(attributes.width) === HIDDEN ? { ...attributes, width: 0, hidden: 1 } : attributes,
    transform: (xml: string, options: { orientation?: string }) => xml
      .replace(/<pageMargins[^>]*\/>|<pageSetup[^>]*\/>/g, '')
      .replace(/(<worksheet[^>]*>)/, '$1<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>')
      .replace('</worksheet>', '<pageMargins left="0.6" right="0.5" top="0.6" bottom="0.5" header="0.3" footer="0.3"/>'
        + `<pageSetup paperSize="1" orientation="${options.orientation ?? 'portrait'}" fitToWidth="1" fitToHeight="0"/></worksheet>`),
  } } },
}

export type WorkbookLine = MemoLine & { kind: string; rate: number; section?: string; paid?: boolean }
type Cell = { value?: string | number; type?: 'Formula' | NumberConstructor | StringConstructor; [k: string]: unknown } | null
type Sheet = { sheet: string; data: Cell[][]; columns: { width: number }[]; stickyRowsCount?: number; orientation?: 'landscape'; showGridLines?: boolean }

// Brand look: Cabernet header band with white text, a Cherry-tinted band every other tutor, light dividers.
const FONT = { fontFamily: 'Calibri', fontSize: 10, textColor: '#2B2D29' }
const INK = BRAND.cabernet
const TINT = shades(BRAND.cherry)[0] // band every other tutor
const TOTAL_FILL = shades(BRAND.cabernet)[1]
const RULE = '#D9D4D6'
const CURRENCY = '"$"#,##0.00'
const isCompletion = (kind: string) => kind.startsWith('completion')
const monthOf = (d: string) => new Date(d + 'T00:00').toLocaleDateString('en-CA', { month: 'long', year: 'numeric' }).toUpperCase()
const longDate = (d: Date) => d.toLocaleDateString('en-CA', { month: 'long', day: 'numeric', year: 'numeric' })

// The title block every sheet starts with (rows 1–5): college line, big title, two detail lines, a spacer.
function titleBlock(span: number, title: string, line1: string, line2: string): Cell[][] {
  const row = (cell: Cell): Cell[] => [cell, ...Array(span - 1).fill(null)]
  return [
    row({ ...FONT, value: 'EXAMPLE COLLEGE · DISTANCE EDUCATION', columnSpan: span, fontWeight: 'bold', fontSize: 9, textColor: BRAND.cherry, height: 18, alignVertical: 'bottom' }),
    row({ ...FONT, value: title, columnSpan: span, fontWeight: 'bold', fontSize: 18, textColor: INK, height: 30, alignVertical: 'center' }),
    row({ ...FONT, value: line1, columnSpan: span, textColor: '#5D6059' }),
    row({ ...FONT, value: line2, columnSpan: span, fontWeight: 'bold', bottomBorderStyle: 'medium', bottomBorderColor: BRAND.cherry, height: 20 }),
    [],
  ]
}
const band = (value: string, align: 'left' | 'center' | 'right' = 'center', extra: Record<string, unknown> = {}): Cell =>
  ({ ...FONT, value, align, fontWeight: 'bold', textColor: '#FFFFFF', backgroundColor: INK, height: 22, alignVertical: 'center', ...extra })

// One group's memo (all faculty lines, or all vocational lines) as a sheet, laid out exactly like the memo payroll
// already gets ("PAYROLL FAC Sept Starts Oct 6.xlsx"): titles in rows 2-5, headers in row 7 across A-J
// (TUTOR NAME, ID, COURSE, INTAKE, RET, SEPT, START, SEPT, COMPL, TOTAL), courses from row 8, the tutor's TOTAL in J on
// their last row, then a blank row and the Account No. row with the totals. RET is never used and the completion pair
// (H, I) is only shown when there are completions, both hidden the way payroll's sheet hides them. Improvements: a
// tinted header row, light banding per tutor with a divider between tutors, bold tutor totals, totals for every column.
function memoSheet(group: 'FACULTY' | 'VOCATIONAL', lines: WorkbookLine[], date: Date): Sheet {
  const months = [...new Set(lines.map((l) => monthOf(l.startDate)))]
  const count = months.length === 1 ? months[0].slice(0, 4).trim() : 'COUNT' // "SEPT"
  // A course a tutor teaches in two sections shows its section ("ENGL 100 D11"); otherwise just the course.
  const label = (l: WorkbookLine) => lines.some((x) => x.instructor === l.instructor && x.course === l.course && x.section !== l.section)
    ? `${l.course} ${l.section ?? ''}`.trim() : l.course
  // Registration and completion lines for the same tutor and course share a row.
  const rows = new Map<string, { tutor: string; id: string; course: string; intake: string; reg?: WorkbookLine; comp?: WorkbookLine }>()
  for (const l of lines) {
    const key = `${l.instructor}|${label(l)}`
    const row = rows.get(key) ?? { tutor: l.instructor, id: l.tutorId ?? '', course: label(l), intake: l.intake ?? '' }
    // Several payments in one pay period can pay the same course: add them up on the one row.
    const add = (prev: WorkbookLine | undefined) => (prev ? { ...prev, students: prev.students + l.students, amount: prev.amount + l.amount, paid: prev.paid && l.paid } : l)
    if (isCompletion(l.kind)) row.comp = add(row.comp); else row.reg = add(row.reg)
    rows.set(key, row)
  }
  const sorted = [...rows.values()].sort((a, b) => a.tutor.localeCompare(b.tutor) || a.course.localeCompare(b.course))
  const completions = sorted.some((r) => r.comp)

  const TITLE = { fontFamily: 'Cambria', fontWeight: 'bold', align: 'center', textColor: INK } // brand serif, payroll's centered titles
  const title = (value: string, fontSize: number, height: number, extra: Record<string, unknown> = {}): Cell[] =>
    [{ ...FONT, ...TITLE, value, fontSize, height, columnSpan: 10, ...extra }, null, null, null, null, null, null, null, null, null]
  const head = (value: string, align: 'left' | 'center' | 'right' = 'center'): Cell => ({ ...FONT, value, align, fontWeight: 'bold', textColor: INK,
    backgroundColor: shades(BRAND.cabernet)[0], topBorderStyle: 'medium', bottomBorderStyle: 'medium', topBorderColor: INK, bottomBorderColor: INK, height: 16, alignVertical: 'center' })
  const data: Cell[][] = [
    [],
    title('TO: PAYROLL DEPARTMENT', 12, 16),
    title('FROM: DISTANCE EDUCATION', 11, 15),
    title(`${group} ${longDate(date)}`, 10, 16),
    title(months.map((m) => `${m} STARTS`).join(' / '), 12, 18, { textColor: '#FFFFFF', backgroundColor: INK, alignVertical: 'center' }), // payroll's dark band
    [],
    [head('TUTOR NAME', 'left'), head('ID'), head('COURSE'), head('INTAKE'), head('RET'), head(count), head('START', 'right'), head(count), head('COMPL', 'right'), head('TOTAL', 'right')],
  ]
  const first = data.length + 1 // row 8, as on payroll's sheet
  let shaded = true
  sorted.forEach((r, i) => {
    const n = data.length + 1
    const startOfTutor = sorted[i - 1]?.tutor !== r.tutor
    const endOfTutor = sorted[i + 1]?.tutor !== r.tutor
    if (startOfTutor) shaded = !shaded
    const top = sorted.findIndex((x) => x.tutor === r.tutor) + first
    const look = { ...FONT, ...(shaded ? { backgroundColor: TINT } : {}), ...(endOfTutor ? { bottomBorderStyle: 'thin', bottomBorderColor: RULE } : {}), height: 13.5, alignVertical: 'center' }
    const c = (v: Cell): Cell => ({ ...look, ...v })
    data.push([
      c(startOfTutor ? { value: r.tutor, fontWeight: 'bold' } : {}),
      c(startOfTutor && r.id ? (/^\d+$/.test(r.id) ? { value: Number(r.id), type: Number, align: 'center' } : { value: r.id, align: 'center' }) : {}),
      c({ value: r.course, align: 'center' }),
      c({ value: r.intake, align: 'center' }),
      c({}),
      c(r.reg ? { value: r.reg.students, type: Number, align: 'center' } : {}),
      c(r.reg ? { value: `F${n}*${r.reg.rate}`, type: 'Formula', format: CURRENCY, align: 'right' } : {}),
      c(r.comp ? { value: r.comp.students, type: Number, align: 'center' } : {}),
      c(r.comp ? { value: `H${n}*${r.comp.rate}`, type: 'Formula', format: CURRENCY, align: 'right' } : {}),
      c(endOfTutor ? { value: `SUM(G${top}:G${n})+SUM(I${top}:I${n})`, type: 'Formula', format: CURRENCY, fontWeight: 'bold', textColor: INK, align: 'right' } : {}),
    ])
  })
  const last = data.length
  const sumOf = (col: string, money: boolean): Cell => ({ ...FONT, value: `SUM(${col}${first}:${col}${last})`, type: 'Formula', fontWeight: 'bold',
    topBorderStyle: 'double', topBorderColor: INK, ...(money ? { format: CURRENCY, align: 'right' } : { align: 'center' }) })
  data.push([])
  data.push([
    { ...FONT, value: `Account No.  ${ACCOUNT_NO}`, columnSpan: 4, fontWeight: 'bold', height: 20, alignVertical: 'center' }, null, null, null, {},
    sumOf('F', false), sumOf('G', true), completions ? sumOf('H', false) : {}, completions ? sumOf('I', true) : {}, { ...sumOf('J', true), textColor: INK, fontSize: 11 },
  ])
  // Payroll's widths; RET (and the completion pair when unused) are hidden, as on their sheet (see printLayout).
  const hide = (width: number, shown: boolean) => ({ width: shown ? width : HIDDEN })
  return { sheet: group === 'FACULTY' ? 'Faculty' : 'Vocational', data, stickyRowsCount: 7, showGridLines: false,
    ...(completions ? { orientation: 'landscape' as const } : {}), // with the completion pair showing it's too wide for portrait
    columns: [{ width: 20 }, { width: 12 }, { width: 14.5 }, { width: 9 }, hide(11, false), { width: 8.7 }, { width: 12 }, hide(8.6, completions), hide(12, completions), { width: 13 }] }
}
// One line per tutor across the whole workbook: their grand total (and, for a finalized payment, whether it's been
// submitted to payroll).
function summarySheet(lines: WorkbookLine[], date: Date): Sheet {
  const tutors = [...new Set(lines.map((l) => l.instructor))].sort((a, b) => a.localeCompare(b))
  const known = lines.every((l) => l.paid !== undefined)
  const span = known ? 8 : 7
  const data: Cell[][] = [
    ...titleBlock(span, 'Summary by tutor', `Every tutor in this memo, registrations and completions together`, `${longDate(date)}  ·  ${tutors.length} tutors`),
    [band('TUTOR NAME', 'left', { indent: 1 }), band('ID'), band('REGISTRATIONS', 'right'), band('REGISTRATION $', 'right'), band('COMPLETIONS', 'right'),
      band('COMPLETION $', 'right'), band('TOTAL', 'right', { indent: 1 }), ...(known ? [band('SUBMITTED')] : [])],
  ]
  const first = data.length + 1
  tutors.forEach((t, i) => {
    const n = data.length + 1
    const mine = lines.filter((l) => l.instructor === t)
    const reg = mine.filter((l) => !isCompletion(l.kind)), comp = mine.filter((l) => isCompletion(l.kind))
    const sum = (ls: WorkbookLine[], f: (l: WorkbookLine) => number) => Math.round(ls.reduce((s, l) => s + f(l), 0) * 100) / 100
    const look = { ...FONT, ...(i % 2 ? { backgroundColor: TINT } : {}), bottomBorderStyle: 'thin', bottomBorderColor: RULE, height: 18, alignVertical: 'center' }
    const c = (v: Cell): Cell => ({ ...look, ...v })
    const submitted = mine.every((l) => l.paid)
    data.push([
      c({ value: t, fontWeight: 'bold', indent: 1 }), c({ value: mine.find((l) => l.tutorId)?.tutorId ?? '', align: 'center', textColor: '#5D6059' }),
      c({ value: sum(reg, (l) => l.students), type: Number }), c({ value: sum(reg, (l) => l.amount), type: Number, format: CURRENCY }),
      c({ value: sum(comp, (l) => l.students), type: Number }), c({ value: sum(comp, (l) => l.amount), type: Number, format: CURRENCY }),
      c({ value: `D${n}+F${n}`, type: 'Formula', format: CURRENCY, fontWeight: 'bold', textColor: INK, indent: 1 }),
      ...(known ? [c({ value: submitted ? '✓ Yes' : 'Not yet', align: 'center', fontWeight: 'bold', textColor: submitted ? BRAND.lake : INK })] : []),
    ])
  })
  const last = data.length
  const totalLook = { ...FONT, fontWeight: 'bold', backgroundColor: TOTAL_FILL, topBorderStyle: 'medium', topBorderColor: INK, height: 22, alignVertical: 'center' }
  const total = (col: string, money: boolean): Cell =>
    ({ ...totalLook, value: `SUM(${col}${first}:${col}${last})`, type: 'Formula', ...(money ? { format: CURRENCY } : {}) })
  data.push([{ ...totalLook, value: 'GRAND TOTAL', textColor: INK, indent: 1 }, { ...totalLook },
    total('C', false), total('D', true), total('E', false), total('F', true), { ...total('G', true), textColor: INK, fontSize: 11, indent: 1 },
    ...(known ? [{ ...totalLook }] : [])])
  data.push([{ ...FONT, value: `Account No.  ${ACCOUNT_NO}`, columnSpan: span, fontWeight: 'bold', height: 22, alignVertical: 'center', indent: 1 }])
  return { sheet: 'Summary', data, stickyRowsCount: 6, orientation: 'landscape', showGridLines: false,
    columns: [{ width: 26 }, { width: 12 }, { width: 15 }, { width: 17 }, { width: 14 }, { width: 16 }, { width: 15 }, { width: 13 }] }
}

// The whole workbook: Faculty, Vocational (only if any), then Summary.
export function payrollSheets(lines: WorkbookLine[], date: Date): Sheet[] {
  const faculty = lines.filter((l) => l.kind === 'faculty' || l.kind === 'completion')
  const vocational = lines.filter((l) => l.kind === 'vocational' || l.kind === 'completion_vocational')
  return [
    ...(faculty.length ? [memoSheet('FACULTY', faculty, date)] : []),
    ...(vocational.length ? [memoSheet('VOCATIONAL', vocational, date)] : []),
    summarySheet(lines, date),
  ]
}
