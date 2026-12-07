import { useState, type ReactNode } from 'react'
import { Card, Group, Stack, Text, Title } from '@mantine/core'

// The Statistics charts, drawn as plain SVG: registrations over time (one line), top courses (one bar per course),
// and changes per upload (stacked: added / dropped / re-registered). Each mark has a hover tooltip; text uses ink,
// never the series colour; the three change colours passed the colour-blind and contrast checks in light and dark.
export const CHANGE = { added: '#1A9AA6', dropped: '#D9480F', 're-registered': '#9358C9' } as const
export type Change = keyof typeof CHANGE
const INK = 'var(--mantine-color-text)', MUTED = 'var(--mantine-color-dimmed)', GRID = 'var(--mantine-color-default-border)'
const SURFACE = 'var(--mantine-color-body)'

// Hover tooltip: follows the pointer inside the chart box.
function useTip() {
  const [tip, setTip] = useState<{ x: number; y: number; body: ReactNode } | null>(null)
  const show = (e: React.MouseEvent, body: ReactNode) => {
    const box = (e.currentTarget as Element).closest('[data-chart]')!.getBoundingClientRect()
    setTip({ x: e.clientX - box.left, y: e.clientY - box.top, body })
  }
  const el = tip && (
    <div style={{ position: 'absolute', left: tip.x + 12, top: tip.y - 8, pointerEvents: 'none', background: 'var(--mantine-color-body)',
      border: `1px solid ${GRID}`, borderRadius: 6, padding: '6px 8px', fontSize: 12, boxShadow: '0 2px 8px rgba(0,0,0,.12)', whiteSpace: 'nowrap', zIndex: 2 }}>{tip.body}</div>
  )
  return { show, hide: () => setTip(null), el }
}
const nice = (at: string) => new Date(at).toLocaleDateString('en-CA', { month: 'short', day: 'numeric' })
const ticks = (max: number) => { const step = Math.max(1, Math.ceil(max / 4)); return [0, step, step * 2, step * 3, step * 4].filter((t) => t <= max + step) }

function ChartCard({ title, note, children }: { title: string; note: string; children: ReactNode }) {
  return (
    <Card withBorder>
      <Stack gap={4}>
        <Title order={5}>{title}</Title>
        <Text size="xs" c="dimmed">{note}</Text>
        {children}
      </Stack>
    </Card>
  )
}

// 1. Total registrations at each class list upload, from the start (base list) onward.
export function RegistrationsLine({ points }: { points: { as_of: string; total: number }[] }) {
  const t = useTip()
  if (points.length < 2) return <ChartCard title="Registrations over time" note="Needs two or more class lists."><span /></ChartCard>
  const W = 760, H = 200, L = 44, R = 24, T = 16, B = 26
  const lo = Math.min(...points.map((p) => p.total)), hi = Math.max(...points.map((p) => p.total))
  const pad = Math.max(2, Math.round((hi - lo) * 0.25)), y0 = Math.max(0, lo - pad), y1 = hi + pad
  const x = (i: number) => L + (i * (W - L - R)) / (points.length - 1)
  const y = (v: number) => T + (H - T - B) * (1 - (v - y0) / (y1 - y0 || 1))
  const grid = [y0, Math.round((y0 + y1) / 2), y1]
  return (
    <ChartCard title="Registrations over time" note="Total registered at each class list upload.">
      <div data-chart style={{ position: 'relative' }} onMouseLeave={t.hide}>
        <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Registrations at each class list upload">
          {grid.map((g) => <g key={g}><line x1={L} x2={W - R} y1={y(g)} y2={y(g)} stroke={GRID} /><text x={L - 6} y={y(g) + 4} textAnchor="end" fontSize={11} fill={MUTED}>{g}</text></g>)}
          <polyline fill="none" stroke="var(--mantine-primary-color-filled)" strokeWidth={2} points={points.map((p, i) => `${x(i)},${y(p.total)}`).join(' ')} />
          {points.map((p, i) => (
            <g key={p.as_of}>
              <circle cx={x(i)} cy={y(p.total)} r={4.5} fill="var(--mantine-primary-color-filled)" stroke={SURFACE} strokeWidth={2} />
              <rect x={x(i) - 18} y={T} width={36} height={H - T - B} fill="transparent"
                onMouseMove={(e) => t.show(e, <><b>{nice(p.as_of)}</b><br />{p.total} registrations{i > 0 && ` (${p.total - points[i - 1].total >= 0 ? '+' : ''}${p.total - points[i - 1].total})`}</>)} />
              <text x={x(i)} y={H - 10} textAnchor="middle" fontSize={11} fill={MUTED}>{nice(p.as_of)}</text>
            </g>
          ))}
          <text x={x(points.length - 1)} y={y(points.at(-1)!.total) - 10} textAnchor="end" fontSize={12} fontWeight={600} fill={INK}>{points.at(-1)!.total}</text>
        </svg>
        {t.el}
      </div>
    </ChartCard>
  )
}

// 2. The top courses for the chosen measure (drops, re-registrations, late, or change), one bar each.
export function TopCourses({ rows, measure }: { rows: { course: string; tutor: string | null; value: number }[]; measure: string }) {
  const t = useTip()
  const top = rows.filter((r) => r.value > 0).slice(0, 10)
  const W = 760, row = 24, bar = 12, L = 120, R = 40, H = Math.max(1, top.length) * row + 8
  const max = Math.max(1, ...top.map((r) => r.value))
  return (
    <ChartCard title={`Top courses · ${measure.toLowerCase()}`} note="Follows the sort buttons above. Up to 10 courses.">
      {top.length === 0 ? <Text size="sm" c="dimmed">None yet.</Text> : (
        <div data-chart style={{ position: 'relative' }} onMouseLeave={t.hide}>
          <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={`Courses with the ${measure.toLowerCase()}`}>
            {top.map((r, i) => {
              const w = ((W - L - R) * r.value) / max, yy = 4 + i * row
              return (
                <g key={r.course} onMouseMove={(e) => t.show(e, <><b>{r.course}</b>{r.tutor && <><br />{r.tutor}</>}<br />{r.value} {measure.replace(/^(Most|Biggest) /, '').toLowerCase()}</>)}>
                  <text x={L - 8} y={yy + 15} textAnchor="end" fontSize={11} fill={INK}>{r.course}</text>
                  <path d={`M${L},${yy + 6} h${Math.max(0, w - 4)} a4,4 0 0 1 4,4 v${bar - 8} a4,4 0 0 1 -4,4 h${-Math.max(0, w - 4)} z`} fill="var(--mantine-primary-color-filled)" />
                  <text x={L + w + 6} y={yy + 15} fontSize={11} fontWeight={600} fill={INK}>{r.value}</text>
                  <rect x={0} y={yy} width={W} height={row} fill="transparent" />
                </g>
              )
            })}
          </svg>
          {t.el}
        </div>
      )}
    </ChartCard>
  )
}

// 3. What each upload changed, stacked: added, dropped, re-registered (2px gaps between segments).
export function ChangesPerUpload({ uploads }: { uploads: { as_of: string; counts: Record<Change, number> }[] }) {
  const t = useTip()
  const kinds = Object.keys(CHANGE) as Change[]
  const W = 760, H = 210, L = 36, R = 12, T = 18, B = 26
  const totals = uploads.map((u) => kinds.reduce((s, k) => s + u.counts[k], 0))
  const max = Math.max(1, ...totals)
  const band = (W - L - R) / Math.max(1, uploads.length), bw = Math.min(40, band * 0.5)
  const y = (v: number) => T + (H - T - B) * (1 - v / max)
  return (
    <ChartCard title="Changes per class list" note="What each upload changed compared with the one before.">
      <Group gap="md">
        {kinds.map((k) => <Group key={k} gap={6}><span style={{ width: 10, height: 10, borderRadius: 2, background: CHANGE[k], display: 'inline-block' }} /><Text size="xs">{k}</Text></Group>)}
      </Group>
      {uploads.length === 0 ? <Text size="sm" c="dimmed">No changes yet.</Text> : (
        <div data-chart style={{ position: 'relative' }} onMouseLeave={t.hide}>
          <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Added, dropped and re-registered per class list upload">
            {ticks(max).map((g) => <g key={g}><line x1={L} x2={W - R} y1={y(g)} y2={y(g)} stroke={GRID} /><text x={L - 6} y={y(g) + 4} textAnchor="end" fontSize={11} fill={MUTED}>{g}</text></g>)}
            {uploads.map((u, i) => {
              const cx = L + band * i + band / 2
              let acc = 0
              const segs = kinds.filter((k) => u.counts[k] > 0).map((k) => { const from = acc; acc += u.counts[k]; return { k, from, to: acc } })
              return (
                <g key={u.as_of} onMouseMove={(e) => t.show(e, <><b>Class list of {nice(u.as_of)}</b>{kinds.map((k) => <div key={k}>{k}: {u.counts[k]}</div>)}</>)}>
                  {segs.map((s, j) => {
                    const top = y(s.to) + (j < segs.length - 1 ? 0 : 0), bottom = y(s.from) - (j > 0 ? 2 : 0)
                    const last = j === segs.length - 1
                    return last
                      ? <path key={s.k} d={`M${cx - bw / 2},${bottom} V${top + 4} a4,4 0 0 1 4,-4 h${bw - 8} a4,4 0 0 1 4,4 V${bottom} z`} fill={CHANGE[s.k]} />
                      : <rect key={s.k} x={cx - bw / 2} y={top} width={bw} height={Math.max(0, bottom - top)} fill={CHANGE[s.k]} />
                  })}
                  <text x={cx} y={y(totals[i]) - 6} textAnchor="middle" fontSize={11} fontWeight={600} fill={INK}>{totals[i]}</text>
                  <text x={cx} y={H - 10} textAnchor="middle" fontSize={11} fill={MUTED}>{nice(u.as_of)}</text>
                  <rect x={cx - band / 2} y={T} width={band} height={H - T - B} fill="transparent" />
                </g>
              )
            })}
          </svg>
          {t.el}
        </div>
      )}
    </ChartCard>
  )
}
