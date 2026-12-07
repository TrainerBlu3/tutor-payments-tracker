import { topicGuides } from './topicGuides.ts'

export type AppTab = 'payments' | 'courses' | 'statistics' | 'compare' | 'activity'

export const sections: Record<AppTab, { title: string; description: string }> = {
  payments: { title: 'Payments', description: "This is where you'll prepare tutor payments, upload class lists, and review payment information." },
  courses: { title: 'Courses', description: "Here's where you'll find your courses, tutor information, and student registration history." },
  statistics: { title: 'Statistics', description: 'See what changed in a term: drops, re-registrations and late registrations, as tables or charts.' },
  compare: { title: 'Compare', description: "Here you can compare student lists from different dates to see who's joined or left a course." },
  activity: { title: 'Activity', description: 'Review the history of changes made in the app, including who made them and when.' },
}

// The route follows the order of the tabs on screen.
export const generalGuide = {
  id: 'general',
  title: 'General tour',
  description: 'A short tour of the five tabs. Next opens each one for you.',
  steps: [
    { tab: 'payments', anchor: 'nav-payments', followUp: "There's a lot here, but don't worry: the Payments guide walks you through it. Let's check out Courses next!" },
    { tab: 'courses', anchor: 'nav-courses', followUp: "Next up, let's take a look at Statistics!" },
    { tab: 'statistics', anchor: 'nav-statistics', followUp: "Let's check out Compare next!" },
    { tab: 'compare', anchor: 'nav-compare', followUp: 'One more to go: Activity.' },
    { tab: 'activity', anchor: 'nav-activity', followUp: "That's all five tabs." },
  ],
} as const

export const practice = { id: 'practice', title: 'Payments Practice', description: 'Work through a whole sample term on a separate TRAINING page, from first upload to Submitted. No live data or connections.' }

export function isAppTab(value: string | null): value is AppTab {
  return value !== null && Object.hasOwn(sections, value)
}

// Help Center order: the recommended path first, then the guide for each other part of the app.
export const pathGuides = [generalGuide.id, topicGuides.payments.id, practice.id]
export const otherGuides = [topicGuides.courses, topicGuides.statistics, topicGuides.compare, topicGuides.activity, topicGuides.settings]
