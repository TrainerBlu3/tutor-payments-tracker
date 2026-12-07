import { parseOfferings, type Offering } from '../imports/parseOfferings.ts'
import { classListWarnings, parseClassList, type ClassListRow } from '../imports/parseClassList.ts'
import { classSheet, laterSheet, offeringsSheet, sampleTerm, type ClassSample } from './fixtures.ts'

export type ClassReview = { rows: ClassListRow[]; asOf: string; warnings: string[] }
export type Batch = { label: string; rows: ClassListRow[]; submitted: string[] }
type ReviewBase = { summary: string[]; warnings: string[] }
export type PendingReview = ReviewBase & ({ kind: 'offerings'; value: Offering[] } | { kind: 'class-list' | 'later'; value: ClassReview })
export type TrainingState = {
  term: string | null; offerings: Offering[]; report: ClassReview | null; later: ClassReview | null; batches: Batch[]
  pending: PendingReview | null; error: string | null; completed: boolean
}
export const initialTraining: TrainingState = { term: null, offerings: [], report: null, later: null, batches: [], pending: null, error: null, completed: false }
export type TrainingAction = { type: 'term'; value: string } | { type: 'review-offerings' }
  | { type: 'review-class-list'; sample: ClassSample } | { type: 'review-later' } | { type: 'confirm' } | { type: 'cancel' }
  | { type: 'set-base' } | { type: 'finalize-new' } | { type: 'toggle-submitted'; batch: number; tutor: string } | { type: 'finish' } | { type: 'reset' }

export const trainingSteps = ['Term', 'Course Offerings', 'Class List', 'Base list', 'New registrations', 'Submitted']

export function trainingStep(state: TrainingState) {
  return state.completed ? 6 : !state.term ? 0 : !state.offerings.length ? 1 : !state.report ? 2 : !state.batches.length ? 3 : state.batches.length === 1 ? 4 : 5
}

const key = (row: ClassListRow) => `${row.crn}|${row.student_id}`
const inBatches = (state: TrainingState) => new Set(state.batches.flatMap((batch) => batch.rows.map(key)))
// Each registration is claimed once: a later list only adds who is in no earlier batch.
export const newRegistrations = (state: TrainingState) => (state.later?.rows ?? []).filter((row) => !inBatches(state).has(key(row)))
// On the base list and gone from the later list: stays claimed, nothing to do.
export const droppedSinceBase = (state: TrainingState) => (state.batches[0]?.rows ?? []).filter((row) => state.later && !state.later.rows.some((later) => key(later) === key(row)))
export const tutorOf = (state: TrainingState, row: ClassListRow) => state.offerings.find((course) => course.crn === row.crn)?.instructor ?? 'Unknown tutor'
export const batchTutors = (state: TrainingState, batch: Batch) => [...new Set(batch.rows.map((row) => tutorOf(state, row)))]
const allSubmitted = (state: TrainingState) => state.batches.length > 1 && state.batches.every((batch) => batchTutors(state, batch).every((tutor) => batch.submitted.includes(tutor)))
export const canFinish = allSubmitted

// Only data preparation and counts. No payment engine, amounts, persistence, credentials or network dependencies.
export function trainingReducer(state: TrainingState, action: TrainingAction): TrainingState {
  switch (action.type) {
    case 'reset': return initialTraining
    case 'term': return action.value === state.term ? state : action.value === sampleTerm.value ? { ...initialTraining, term: action.value } : { ...state, error: 'Choose the sample term to continue.' }
    case 'cancel': return { ...state, pending: null, error: null }
    case 'set-base': return state.report && !state.batches.length ? { ...state, batches: [{ label: 'Base list (Payroll batch 1)', rows: state.report.rows, submitted: [] }] } : state
    case 'finalize-new': {
      const rows = newRegistrations(state)
      return rows.length ? { ...state, batches: [...state.batches, { label: 'New registrations (Payroll batch 2)', rows, submitted: [] }] } : state
    }
    case 'toggle-submitted': return { ...state, batches: state.batches.map((batch, index) => index !== action.batch ? batch : {
      ...batch, submitted: batch.submitted.includes(action.tutor) ? batch.submitted.filter((tutor) => tutor !== action.tutor) : [...batch.submitted, action.tutor] }) }
    case 'finish': return allSubmitted(state) ? { ...state, completed: true } : state
    case 'confirm': {
      const pending = state.pending
      if (!pending) return state
      if (pending.kind === 'offerings') return { ...state, offerings: pending.value, report: null, pending: null, error: null }
      if (pending.kind === 'later') return { ...state, later: pending.value, pending: null, error: null }
      return { ...state, report: pending.value, pending: null, error: null }
    }
    case 'review-offerings':
    case 'review-class-list':
    case 'review-later': {
      try {
        if (!state.term) throw Error('Choose the sample term first.')
        if (action.type === 'review-offerings') {
          const value = parseOfferings(offeringsSheet)
          return { ...state, error: null, pending: { kind: 'offerings', value, warnings: [],
            summary: ['TRAINING Course Offerings', sampleTerm.label, `${value.length} courses with fictional tutor names and course dates`] } }
        }
        if (!state.offerings.length) throw Error('Load and confirm the sample Course Offerings first.')
        const parsed = parseClassList(action.type === 'review-later' ? laterSheet : classSheet(action.sample))
        const inFile = new Set(parsed.rows.map((row) => row.crn))
        const warnings = classListWarnings({ asOf: parsed.asOf, terms: [...new Set(parsed.rows.map((row) => row.term))],
          selectedTerm: state.term, registered: parsed.rows.length, latest: null,
          missing: state.offerings.filter((course) => !inFile.has(course.crn)).map((course) => `${course.subject} ${course.course} ${course.section}`) })
        return { ...state, error: null, pending: { kind: action.type === 'review-later' ? 'later' : 'class-list', value: { rows: parsed.rows, asOf: parsed.asOf, warnings }, warnings,
          summary: ['TRAINING Class List', sampleTerm.label, `Data as of ${parsed.asOf.replace('T', ' ')} · no final grades`,
            `${parsed.rows.length} registrations in ${inFile.size} ${inFile.size === 1 ? 'course' : 'courses'}`] } }
      } catch (error) {
        return { ...state, pending: null, error: `${error instanceof Error ? error.message : 'Could not read this sample.'} Nothing was saved. Choose another sample and try again.` }
      }
    }
  }
}
