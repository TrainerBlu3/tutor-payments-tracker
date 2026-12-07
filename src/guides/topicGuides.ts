import type { AppTab } from './registry.ts'
import { paymentsSteps, type PaymentsGuideContext } from './paymentsGuide.ts'

export type GuideStep = {
  anchor: string; title: string; body: string
  empty?: string // shown instead of body while the control isn't on screen (no data yet)
  adapt?: (context: PaymentsGuideContext) => string | null // body for a term in a particular state
  when?: (context: PaymentsGuideContext) => boolean // the step exists only for a term in this state
  subTab?: string; example?: boolean; practiceLink?: boolean
}
export type TopicId = 'payments' | 'courses' | 'statistics' | 'compare' | 'activity' | 'settings'
export type TopicGuide = { id: TopicId; title: string; description: string; tab: AppTab | null; steps: GuideStep[] }

const noData = 'It appears once a class list has been uploaded on the Payments tab.'

export const topicGuides: Record<TopicId, TopicGuide> = {
  payments: { id: 'payments', title: 'Payments guide', tab: 'payments', steps: paymentsSteps,
    description: 'From first upload to Submitted, in the order you do the work. It changes nothing.' },
  courses: { id: 'courses', title: 'Courses guide', tab: 'courses',
    description: 'Find a course, read its numbers and keep tutor details right.',
    steps: [
      { anchor: 'courses-search', title: 'Find a course', body: 'Search by course, title, CRN or tutor. The list covers every course in the selected term’s uploads.', empty: `You can search by course, title, CRN or tutor. ${noData}` },
      { anchor: 'courses-table', title: 'Read the table', body: 'Enrolled is the latest class list, and Claimed is what has gone into a batch. Orange marks something to check: a missing tutor ID, or a registrar count that differs.', empty: `The course table shows enrolled and claimed counts for each course. ${noData}` },
      { anchor: 'courses-table', title: 'Open a course', body: 'Click a row for that course’s history and every registration, with its status. You can correct the Payroll name, tutor ID and intake there, and export a CSV.', empty: `Clicking a course opens its history and registrations. ${noData}` },
      { anchor: 'courses-table', title: 'Rate type', body: 'Each course is Faculty or Vocational, which sets its pay rates. Only PNUR 113 is Vocational, so check it at the start of a term.', empty: `Each course is Faculty or Vocational, which sets its pay rates. ${noData}` },
      { anchor: 'courses-import', title: 'Import Payroll memo', body: 'Paste rows from the office’s memo to fill in Payroll names, tutor IDs and intakes for the term. Do this each term. If the rows include a count, it is kept as what was already paid outside the app, which turns on Late registrations in Payments, so import it before setting the base list.', empty: `Import Payroll memo fills in Payroll names, tutor IDs and intakes. ${noData}` },
      { anchor: 'courses-emails', title: 'Tutor emails', body: 'Save tutor addresses here so payment statements can open as ready-to-send email drafts.', empty: `Tutor emails stores the addresses used for statement drafts. ${noData}` },
      { anchor: 'courses-brightspace', title: 'Brightspace', body: 'This optional section lists courses synced from Brightspace as a cross-check. Payroll batches do not need it.', empty: `An optional Brightspace section lists synced courses as a cross-check. Payroll batches do not need it. ${noData}` },
    ] },
  statistics: { id: 'statistics', title: 'Statistics guide', tab: 'statistics',
    description: 'See what changed in a term and download registrations by course.',
    steps: [
      { anchor: 'stats-view', title: 'Choose a view', body: 'Table lists every course, Charts shows the top courses and changes over time, and Registrations gives a total per course with an Excel download.', empty: `You can view this as a table, as charts, or as a total per course with an Excel download. ${noData}` },
      { anchor: 'stats-tiles', title: 'The term at a glance', body: 'These totals compare the base list with the latest class list. A drop is someone who left, re-registered means they came back, and late means they were not on the starting list.', empty: `These totals compare the base list with the latest class list. ${noData}` },
      { anchor: 'stats-table', title: 'By course', body: 'Sort to find the courses with the most drops, re-registrations or late registrations. Below the table, every change is listed upload by upload.', empty: `The table breaks the totals down per course. ${noData}` },
    ] },
  compare: { id: 'compare', title: 'Compare guide', tab: 'compare',
    description: 'See who was added, dropped or newly completed between two class lists.',
    steps: [
      { anchor: 'compare-mode', title: 'What to compare', body: 'Class lists (Banner) compares two uploaded reports, and that is the one you will normally use. Brightspace scans is the older comparison of nightly snapshots.', empty: `You will normally compare two uploaded class lists. There is also an older comparison of Brightspace snapshots. ${noData}` },
      { anchor: 'compare-lists', title: 'Pick two lists', body: 'Choose an earlier list on the left and a later one on the right. The two newest are picked for you. This is read-only and never changes pay.', empty: 'You choose an earlier and a later class list here, once a term has two. This is read-only and never changes pay.' },
      { anchor: 'compare-results', title: 'Read the result', body: 'The counts show who was added, dropped and newly completed. Completions appear only when the later list has grades.', empty: 'Counts of added, dropped and newly completed appear here once a term has two class lists to compare.' },
      { anchor: 'compare-filter', title: 'Search and export', body: 'Narrow the list by course, tutor or student, filter by type of change, and export what you see as a CSV.', empty: 'When there are changes to show, you can search them, filter by type and export a CSV.' },
    ] },
  activity: { id: 'activity', title: 'Activity guide', tab: 'activity',
    description: 'Check who did what, and when.',
    steps: [
      { anchor: 'activity-table', title: 'The audit trail', body: 'Everything anyone has done is listed here, newest first: uploads, batches, Submitted marks and rate changes. It cannot be edited or deleted.' },
      { anchor: 'activity-filter', title: 'Filter by kind', body: 'Show only uploads, payments or settings changes when you are looking for something specific.' },
      { anchor: 'activity-search', title: 'Search', body: 'Type a tutor, a term or a person’s name. Load older activity at the bottom of the list goes further back before you search again.' },
    ] },
  settings: { id: 'settings', title: 'Messages and Settings guide', tab: null,
    description: 'Find past pop-ups, and set up your account, pay rates, statements and display.',
    steps: [
      { anchor: 'header-messages', title: 'Messages', body: 'Every pop-up shown in this browser is kept here, so you can reread one after it disappears. Activity is the shared record for everyone; Messages is only yours.' },
      { anchor: 'account-menu', title: 'Your account menu', body: 'Settings and Sign out are under your name. The next steps explain the four Settings tabs.' },
      { anchor: 'account-menu', title: 'Account', body: 'Change your username, email and password. Administrators can also reset a staff member’s password here.' },
      { anchor: 'account-menu', title: 'Pay rates', body: 'Tutor pay rates per registration and completion, for Faculty and Vocational courses. They are shared by everyone, and each change is logged in Activity.' },
      { anchor: 'account-menu', title: 'Statements', body: 'Choose statement colours, whether student names are listed, and whether the term shows as a code or a name.' },
      { anchor: 'account-menu', title: 'Display', body: 'Light or dark theme, accent colour, text size, reduced motion and simple dates.' },
    ] },
}

export const guideSteps = (guide: TopicGuide, context: PaymentsGuideContext) => guide.steps.filter((step) => step.when?.(context) ?? true)

export function stepText(step: GuideStep, context: PaymentsGuideContext, missing: boolean) {
  if (missing) return step.empty ?? step.body
  return step.adapt?.(context) ?? step.body
}
