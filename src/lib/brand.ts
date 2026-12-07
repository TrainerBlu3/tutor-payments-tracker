import type { MantineColorsTuple } from '@mantine/core'

// App palette: a primary accent, then secondary colours (names kept from the original theme).
export const BRAND = {
  cherry: '#C2185B', cabernet: '#6D2E46', lake: '#1F6F78', sky: '#3BB3C3', lavender: '#5B3C88',
  lilac: '#C9A3E6', sunset: '#F28C28', peach: '#D9603B', charcoal: '#4A4E45',
} as const
export type BrandColor = keyof typeof BRAND

// Mantine wants 10 shades per colour; index 6 is the brand value itself, lighter tints below, darker shades above.
const mix = (hex: string, to: number, t: number) =>
  '#' + [1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * (1 - t) + to * t).toString(16).padStart(2, '0')).join('')
export const shades = (hex: string) =>
  [0.92, 0.8, 0.65, 0.5, 0.35, 0.18].map((t) => mix(hex, 255, t)).concat(hex, mix(hex, 0, 0.15), mix(hex, 0, 0.3), mix(hex, 0, 0.45)) as unknown as MantineColorsTuple
export const brandColors = Object.fromEntries(Object.entries(BRAND).map(([name, hex]) => [name, shades(hex)])) as Record<BrandColor, MantineColorsTuple>
