import { notifications } from '@mantine/notifications'

// Every pop-up the app shows, kept so a dismissed one can be read again (header → Messages). Also the one place that
// words messages the office's way, including ones that come from the database ("instructor" → "tutor",
// "learner"/"student" → "registration"). Kept per browser, newest 100.
export type Message = { at: string; title: string; message: string; color: string }

const KEY = 'messages'
const listeners = new Set<() => void>()

export const wording = (s: string) => s
  .replace(/\bno new students to pay for\b/gi, 'no new registrations to claim').replace(/\bno new students\b/gi, 'no new registrations')
  .replace(/\bnew-learner payments\b/g, 'later Payroll batches').replace(/\bnew-learner\b/g, 'new-registration')
  .replace(/\b(A|a)n instructor\b/g, '$1 tutor')
  .replace(/\bmarked paid\b/g, 'marked submitted').replace(/\bmark them unpaid\b/g, 'mark them not submitted')
  .replace(/\b(I|i)nstructor(s?)\b/g, (_, i, s) => `${i === 'I' ? 'T' : 't'}utor${s}`)
  .replace(/\b(L|l)earner(s?)\b/g, (_, l, s) => `${l === 'L' ? 'R' : 'r'}egistration${s}`)

export function readMessages(): Message[] {
  try { return JSON.parse(localStorage.getItem(KEY) ?? '[]') } catch { return [] }
}
export function clearMessages() {
  try { localStorage.removeItem(KEY) } catch { /* nothing kept anyway */ }
  listeners.forEach((f) => f())
}
export function onMessages(f: () => void) {
  listeners.add(f)
  return () => { listeners.delete(f) }
}

// Wraps notifications.show once, at startup: rewords the text, records it, then shows it as before.
export function recordNotifications() {
  const show = notifications.show
  ;(notifications as { show: typeof show }).show = (n) => {
    const text = (v: unknown) => (typeof v === 'string' ? wording(v) : v)
    const shown = { ...n, title: text(n.title), message: text(n.message) } as typeof n
    const entry: Message = { at: new Date().toISOString(), title: String(shown.title ?? ''), message: String(shown.message ?? ''), color: n.color ?? 'blue' }
    try { localStorage.setItem(KEY, JSON.stringify([entry, ...readMessages()].slice(0, 100))) } catch { /* still shown, just not kept */ }
    listeners.forEach((f) => f())
    return show(shown)
  }
}
