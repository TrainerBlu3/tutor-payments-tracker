import type { GuideStep } from './topicGuides.ts'

// paidOutside: a Payroll memo with counts was imported, so the term's first payment happened outside the app (Fall 2026).
export type PaymentsGuideContext = { hasTerm: boolean; hasBase: boolean; archived: boolean; paidOutside: boolean }

// The Payments guide follows the real order of the work. It only explains: nothing here uploads, finalizes or changes data.
export const paymentsSteps: GuideStep[] = [
  { anchor: 'payments-term', title: 'Choose the term', body: 'Everything on this page belongs to the term selected here, so check it first. A new term appears after its first class list is uploaded.',
    empty: 'The term menu appears after the first class list is uploaded. Until then there is nothing to choose, so the next steps show where each report goes.', practiceLink: true },
  { anchor: 'upload-offerings', title: '1. Course offerings', body: 'Start here, once per term. This report supplies the courses, tutor names and dates, and it decides which courses count as Distance Education. A tick shows when it’s done.' },
  { anchor: 'upload-class-list', title: '2. Class list', body: 'The Banner Multi-Class List shows who is registered on its “Data as of” date, and final grades if the report includes them. It can’t be saved until its term has Course offerings. After that, upload a new one as often as you need.' },
  { anchor: 'upload-class-list', title: 'Review before saving', body: 'Every upload opens a review window first: term, report date and row counts, with anything unusual in an orange box. Cancel saves nothing. Open the example to see one.', example: true },
  { anchor: 'payments-baseline', subTab: 'base', title: 'Baseline date', body: 'Registrations withdrawn on or before this date are never claimed. Everyone on the list at this date is claimed, even if they drop later. It is normally day 18 of the term.',
    empty: 'The baseline date appears here once a term has data. It is normally day 18 of the term.',
    adapt: (c) => c.hasBase ? 'This is the date a term’s list counts as stable, normally day 18. Registrations withdrawn on or before it are never claimed. This term’s base list is already set, so the date is locked. Undoing the base list is the only way to change it.' : null },
  { anchor: 'payments-base-tab', subTab: 'base', title: 'Set the base list', body: 'Once the baseline has passed, the latest class list becomes the base list. Set as base list creates Payroll batch 1, so check the tutors and counts first. If the term’s first payment was made outside the app, import that Payroll memo on the Courses tab before you do this.',
    empty: 'The base list is the starting set of registrations for a term. Setting it creates Payroll batch 1. This tab appears once a term has data.',
    adapt: (c) => c.hasBase ? 'The base list is the starting list of registrations for a term, and it becomes Payroll batch 1. This term’s is already set. Later batches are compared against it and every earlier batch, so nobody is claimed twice.' : null },
  // Only in a term first paid outside the app. The first needs the panel on screen, which goes away once the base list is set.
  { anchor: 'payments-late', subTab: 'base', title: 'Late registrations', when: (c) => c.paidOutside && !c.hasBase,
    body: 'Do this before Set as base list. This term’s first payment was made outside the app, so anyone who registered after it is late. Tick them here and they go to New registrations instead; left in the base list, their tutor is never paid for them. Where a course has more students than were paid, the app ticks that many with Banner code RE, which staff enter for late students. The ticks are a best guess, so open this section and have the office confirm them. Use Show all if it’s there: a late student can hide behind a drop, where the totals still match.' },
  { anchor: 'payments-base-tab', subTab: 'base', title: 'Batch 1 is already paid', when: (c) => c.paidOutside,
    body: 'In this term, everyone in the base list was paid outside the app, so it must not go to Payroll again. Once the base list is set, mark all its tutors Submitted. Late students then appear under New registrations, to claim as a normal batch. The Download Payroll memo button leaves out the courses already paid this way and says so. Batch detail, under the base list’s Downloads, still shows the whole batch, so it is not for Payroll.' },
  { anchor: 'payments-new-tab', subTab: 'new', title: 'New registrations', body: 'After the base list, this tab shows registrations that are not in any earlier batch. Upload a newer class list whenever the office wants to claim them.',
    empty: 'After the base list, this tab shows registrations that are not in any earlier batch. It appears once a term has data.',
    adapt: (c) => c.archived ? 'This tab shows registrations that are not in any earlier batch. This term is archived, so new registration batches are blocked. Completions can still be finalized.' : null },
  { anchor: 'payments-finalize', subTab: 'new', title: 'Finalize for Payroll', body: 'Draft downloads let you check a batch first. Finalizing records it permanently, and each registration is claimed once. It is blocked while a course has no tutor.',
    empty: 'Finalize for Payroll appears on this tab once the base list is set. Finalizing records a batch permanently, and each registration is claimed once.' },
  { anchor: 'payments-completions-tab', subTab: 'completions', title: 'Completions', body: 'When a student finishes a course, the tutor earns a completion fee, once, on top of the registration fee. A student counts when their Final Grade is a number above 0. A grade of 0, a blank or a letter code such as W (withdrawn) does not count. To see completions, upload a class list that has a Final Grade column. They can still be claimed after a term is archived, because grades often arrive late.',
    empty: 'When a student finishes a course with a Final Grade above 0, the tutor earns a completion fee, once, on top of the registration fee. This tab appears once a term has data.' },
  { anchor: 'payments-tutors-tab', subTab: 'instructors', title: 'Tutors this term', body: 'One row per tutor: base list, new registrations, completions, total and what is not submitted yet. Open a tutor to see each batch and its paper trail.',
    empty: 'This tab gives one row per tutor for the whole term. It appears once a term has data.' },
  { anchor: 'payments-tutors-tab', subTab: 'instructors', title: 'Mark as Submitted', body: 'After a batch has gone to Payroll, mark each tutor Submitted, here or on the batch itself. The latest batch can be undone only while nobody in it is marked Submitted.' },
  { anchor: 'payments-memo', subTab: 'memo', title: 'Payroll memo', body: 'This is the Excel workbook Payroll receives. There is one memo per 14-day pay period, with only that period’s batches, so check the period before downloading.',
    empty: 'The Payroll memo has its own tab once a term has data. There is one memo per 14-day pay period.' },
  { anchor: 'payments-statements', title: 'Statements and emails', body: 'Statement options chooses how tutor statements are built: web page or Excel, which batches, and which Outlook. Emails open as drafts, and nothing is sent until you press Send in Outlook.' },
  { anchor: 'payments-archive', title: 'Finish a term', body: 'Archive a term when its registrations are done. That blocks new registration batches only, and you can restore it. A class list can be deleted only if no batch used it.',
    empty: 'When a term has data, you can archive it from the bottom of this page. That blocks new registration batches only, and you can restore it.' },
]
