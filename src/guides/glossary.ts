// The app's own words, explained once. Guide text marks them automatically, and Help lists them all.
// Must stay free of app imports: Payments Practice uses this too and may not load live code.
export type GlossaryEntry = { name: string; definition: string; forms: string[] }

export const glossary: GlossaryEntry[] = [
  { name: 'Banner', forms: ['Banner'], definition: 'The college’s student records system. The reports you upload here are exported from it.' },
  { name: 'Base list', forms: ['base list', 'base lists'], definition: 'The starting list of registrations for a term, taken at the baseline date. Setting it creates Payroll batch 1. Everyone on it is claimed, even if they drop later.' },
  { name: 'Baseline date', forms: ['baseline date', 'baseline'], definition: 'The date a term’s list counts as stable, normally day 18. Anyone who withdrew on or before it is never claimed.' },
  { name: 'Brightspace', forms: ['Brightspace'], definition: 'The college’s learning system. Here it is only an optional cross-check; Payroll batches do not need it.' },
  { name: 'Claimed', forms: ['claimed', 'claim', 'claims'], definition: 'Included in a Payroll batch, so tutor pay has been requested for it. Each registration is claimed only once.' },
  { name: 'Class list', forms: ['class list', 'class lists'], definition: 'The Banner Multi-Class List report: who is registered in each course on its “Data as of” date, sometimes with final grades.' },
  { name: 'Completion', forms: ['completion', 'completions'], definition: 'A registration whose Final Grade is a number above 0. The tutor earns a separate fee for it, once, on top of the registration fee.' },
  { name: 'Course offerings', forms: ['course offerings'], definition: 'The Banner report of a term’s Distance Education courses, with tutor names and dates. It is uploaded once per term, before any class list.' },
  { name: 'CRN', forms: ['CRN'], definition: 'Banner’s number for one section of a course in one term.' },
  { name: 'Data as of', forms: ['Data as of'], definition: 'The date and time a report was exported from Banner, shown in its title line.' },
  { name: 'Distance Education', forms: ['Distance Education'], definition: 'The courses this office arranges tutor pay for: sections D11 and D12 in Banner.' },
  { name: 'Faculty', forms: ['Faculty'], definition: 'The rate type for every course except PNUR 113. It sets which pay rates apply.' },
  { name: 'Finalize', forms: ['finalize', 'finalizes', 'finalized', 'finalizing'], definition: 'Records a batch permanently, ready to go to Payroll. Only the latest batch can be undone, and only while nobody in it is marked Submitted.' },
  { name: 'Intake', forms: ['intake', 'intakes'], definition: 'When a course runs: S for September, J for January, M for May. SJM means all three.' },
  { name: 'Late registration', forms: ['late registration', 'late registrations'], definition: 'A registration that was not on the term’s starting list.' },
  { name: 'Pay period', forms: ['pay period', 'pay periods'], definition: 'A fixed 14-day window, counted from the base list day or a start date the office sets. Each one has its own Payroll memo.' },
  { name: 'Payroll batch', forms: ['payroll batch', 'payroll batches', 'batch', 'batches'], definition: 'A group of registrations or completions finalized together to go to Payroll. The base list is batch 1.' },
  { name: 'Payroll memo', forms: ['payroll memo', 'payroll memos', 'memo', 'memos'], definition: 'The Excel workbook the office sends to Payroll, showing what each tutor is owed for a pay period.' },
  { name: 'Registration', forms: ['registration', 'registrations'], definition: 'One student in one course. Tutor pay is per registration.' },
  { name: 'Submitted', forms: ['submitted'], definition: 'Shows that a tutor’s part of a batch has gone to Payroll. The app does not send it; you mark it after sending.' },
  { name: 'Vocational', forms: ['vocational'], definition: 'The rate type for PNUR 113, which has its own pay rates.' },
]

const lookup = new Map(glossary.flatMap((entry) => entry.forms.map((form) => [form.toLowerCase(), entry] as const)))
// Longest first, so "Payroll batch" wins over "batch". The lookarounds keep "claim" out of "reclaim" and hyphenated words.
const pattern = new RegExp(`(?<![\\w-])(${[...lookup.keys()].sort((a, b) => b.length - a.length).join('|')})(?![\\w-])`, 'gi')

export type TextPart = string | { text: string; entry: GlossaryEntry }

// Marks each word once per text, so a tip never fills up with underlines. Words in the step's title are left alone:
// the step is already explaining them.
export function splitTerms(text: string, title = ''): TextPart[] {
  const done = new Set<GlossaryEntry>([...title.matchAll(pattern)].map((match) => lookup.get(match[0].toLowerCase())!))
  const parts: TextPart[] = []
  let at = 0
  for (const match of text.matchAll(pattern)) {
    const entry = lookup.get(match[0].toLowerCase())!
    if (done.has(entry)) continue
    done.add(entry)
    if (match.index > at) parts.push(text.slice(at, match.index))
    parts.push({ text: match[0], entry })
    at = match.index + match[0].length
  }
  if (at < text.length) parts.push(text.slice(at))
  return parts
}

export const hasTerms = (text: string, title?: string) => splitTerms(text, title).some((part) => typeof part !== 'string')
