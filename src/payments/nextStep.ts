export type NextStep = { text: string; tab?: string; action?: string }

const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

// The one line above the sub-tabs: what this term needs next. It only points; nothing here changes data.
// A batch waiting to go to Payroll comes before starting a new one.
export function nextStep({ hasCourses, hasBase, paidOutside, archived, due, completions, baseNotSubmitted, notSubmitted }: {
  hasCourses: boolean; hasBase: boolean; paidOutside: boolean; archived: boolean
  due: number // registrations ready to claim: the base list before it is set, new registrations after
  completions: number
  baseNotSubmitted: number; notSubmitted: number // tutors not marked Submitted, in the base list and in every batch
}): NextStep | null {
  if (!hasBase) {
    if (archived || !hasCourses) return null
    return due > 0 ? { text: `${count(due, 'registration')} ready for the base list`, tab: 'base', action: 'Review' }
      : { text: 'Waiting for the baseline date' }
  }
  if (paidOutside && baseNotSubmitted > 0) return { text: `Batch 1 was already paid outside the app. Mark ${count(baseNotSubmitted, 'tutor')} Submitted`, tab: 'base', action: 'Open base list' }
  if (notSubmitted > 0) return { text: `${count(notSubmitted, 'tutor')} not marked Submitted. Send the Payroll memo, then mark them`, tab: 'memo', action: 'Open Payroll memo' }
  if (due > 0 && !archived) return { text: `${count(due, 'new registration')} to review`, tab: 'new', action: 'Review' }
  if (completions > 0) return { text: `${count(completions, 'completion')} to review`, tab: 'completions', action: 'Review' }
  return archived ? null : { text: 'All caught up' }
}
