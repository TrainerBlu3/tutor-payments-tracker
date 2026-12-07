import { generalGuide, type AppTab } from './registry.ts'

export type GuideState = {
  status: 'idle' | 'running' | 'completed'
  step: number
  detour: AppTab | null
  familiarDetour: boolean
  seen: AppTab[]
}

export const idleGuide: GuideState = { status: 'idle', step: 0, detour: null, familiarDetour: false, seen: [] }

const see = (seen: AppTab[], tab: AppTab) => seen.includes(tab) ? seen : [...seen, tab]

export function startGuide(): GuideState {
  return { ...idleGuide, status: 'running', seen: [generalGuide.steps[0].tab] }
}

// Next and Back open the tab themselves, so this only decides what a tab change means for the route.
export function visitTab(state: GuideState, tab: AppTab): GuideState {
  if (state.status !== 'running') return state
  const expected = generalGuide.steps[state.step].tab
  const next = generalGuide.steps[state.step + 1]?.tab
  if (tab === expected) return { ...state, detour: null, familiarDetour: false, seen: see(state.seen, tab) }
  // Opening the next stop directly works too.
  if (!state.detour && tab === next) return { ...state, step: state.step + 1, seen: see(state.seen, tab) }
  return { ...state, detour: tab, familiarDetour: state.seen.includes(tab), seen: see(state.seen, tab) }
}

export function resumeGuide(state: GuideState): GuideState {
  return { ...state, detour: null, familiarDetour: false }
}

export function nextStep(state: GuideState): GuideState {
  if (state.status !== 'running' || state.detour) return state
  if (state.step === generalGuide.steps.length - 1) return { ...state, status: 'completed' }
  const step = state.step + 1
  return { ...state, step, seen: see(state.seen, generalGuide.steps[step].tab) }
}

export function previousStep(state: GuideState): GuideState {
  if (state.status !== 'running' || state.step === 0) return state
  const step = state.step - 1
  return { ...state, step, detour: null, familiarDetour: false, seen: see(state.seen, generalGuide.steps[step].tab) }
}
