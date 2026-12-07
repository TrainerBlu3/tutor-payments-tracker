// Pay periods: fixed 14-day windows counted from an anchor date — the term's base list day, unless the office set a
// start date to line up with Payroll's calendar. Each period's memo covers only the payments finalized inside it, so
// totals never carry over from earlier periods.
export type Period = { index: number; start: string; end: string } // dates as YYYY-MM-DD, end inclusive

const DAY = 864e5
const utc = (d: string) => Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10)))
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10)
// A finalized time (timestamp) as the office's local calendar day.
export const localDay = (at: string) => new Date(at).toLocaleDateString('en-CA')

export function periodOf(day: string, anchor: string): Period {
  const index = Math.floor((utc(day) - utc(anchor)) / (14 * DAY))
  const start = utc(anchor) + index * 14 * DAY
  return { index, start: iso(start), end: iso(start + 13 * DAY) }
}

// What a pay-period memo should ask Payroll for from one batch. A base list course with an imported "already paid" count
// went through outside the app (Fall 2026), so it must not be asked for again. Courses without a count stay in.
// A batch's own Batch detail button still shows the whole batch.
export function memoRows<R extends { crn: string }>(run: { kind: string }, rows: R[], paidCounts: Record<string, number>) {
  return run.kind === 'base' ? rows.filter((r) => !paidCounts[r.crn]) : rows
}

// The periods that have payments, newest first, each with its payments (anything with a created_at).
export function groupByPeriod<R extends { created_at: string }>(runs: R[], anchor: string) {
  const groups = new Map<number, { period: Period; runs: R[] }>()
  for (const r of runs) {
    const period = periodOf(localDay(r.created_at), anchor)
    const g = groups.get(period.index) ?? { period, runs: [] }
    g.runs.push(r)
    groups.set(period.index, g)
  }
  return [...groups.values()].sort((a, b) => b.period.index - a.period.index)
}
