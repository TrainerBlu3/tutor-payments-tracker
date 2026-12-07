// Every identifier and person below is fictional. Cell arrays use the same structure as the Excel reader's output.
export const sampleTerm = { value: '202630', label: 'Fall 2026 — sample term', baseline: '2026-09-27' }
export const offeringsSheet: unknown[][] = [
  ['TRAINING — fictional Course Offerings'],
  ['Term', 'CRN', 'Subj', 'Course', 'Section', 'Instructor', 'Dept', 'Start Date', 'End Date', 'Enrolled'],
  ['202630', 'TRAIN-CRN-01', 'DEMO', '100', 'D11', 'River Example', 'DE', '2026-09-09', '2026-12-18', 2],
  ['202630', 'TRAIN-CRN-02', 'DEMO', '200', 'D11', 'Jordan Sample', 'DE', '2026-09-09', '2026-12-18', 1],
]
const classHeader = ['Term', 'CRN', 'Subj', 'Number', 'Course Title', 'Section', 'Student ID', 'First Name', 'Last Name', 'Email', 'Registration Code']
const title = ['TRAINING Multi-Class List (Data as of 27-Sep-2026 07:00:00 AM)']
const rows = [
  ['202630', 'TRAIN-CRN-01', 'DEMO', '100', 'Sample Course One', 'D11', 'TRAIN-STUDENT-01', 'Alex', 'Example', 'alex@example.invalid', 'RE'],
  ['202630', 'TRAIN-CRN-01', 'DEMO', '100', 'Sample Course One', 'D11', 'TRAIN-STUDENT-02', 'Sam', 'Sample', 'sam@example.invalid', 'IR'],
  ['202630', 'TRAIN-CRN-02', 'DEMO', '200', 'Sample Course Two', 'D11', 'TRAIN-STUDENT-03', 'Taylor', 'Fiction', 'taylor@example.invalid', 'RE'],
]
export type ClassSample = 'complete' | 'warning' | 'invalid'
export const classSamples: { value: ClassSample; label: string }[] = [
  { value: 'complete', label: 'Complete sample — both courses' },
  { value: 'warning', label: 'Warning sample — one course missing' },
  { value: 'invalid', label: 'Wrong report — practise recovering from an error' },
]
export function classSheet(sample: ClassSample): unknown[][] {
  if (sample === 'invalid') return offeringsSheet
  return [title, classHeader, ...(sample === 'warning' ? rows.slice(0, 2) : rows)]
}
// A later report: Sam has dropped (stays claimed in the base list) and Morgan is new (to be claimed once).
export const laterSheet: unknown[][] = [
  ['TRAINING Multi-Class List (Data as of 15-Oct-2026 07:00:00 AM)'], classHeader, rows[0], rows[2],
  ['202630', 'TRAIN-CRN-02', 'DEMO', '200', 'Sample Course Two', 'D11', 'TRAIN-STUDENT-04', 'Morgan', 'Fiction', 'morgan@example.invalid', 'RE'],
]
