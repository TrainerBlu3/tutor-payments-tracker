import { StrictMode, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import '@mantine/core/styles.css'
import '@mantine/notifications/styles.css'
import '@mantine/dates/styles.css'
import { MantineProvider, Table, createTheme } from '@mantine/core'
import { Notifications } from '@mantine/notifications'
import App from './App.tsx'
import { BRAND, brandColors } from './lib/brand.ts'
import { recordNotifications } from './lib/messages.ts'

recordNotifications() // every pop-up is reworded and kept for the Messages panel
import { PrefsProvider, usePrefs } from './lib/prefs.tsx'

// Mantine's defaults are too faint as text on white: greys 3.3:1 and 2.1:1, orange 2.6:1, red and green about 3:1 or less.
// Warnings protect pay, so they must be the easy thing to read.
const readableText = () => ({
  variables: {},
  light: { '--mantine-color-dimmed': '#667079', '--mantine-color-placeholder': '#667079', '--app-warning': '#c2410c', '--app-danger': '#c92a2a', '--app-done': '#267a38' },
  dark: { '--app-warning': '#ffa94d', '--app-danger': '#ff8787', '--app-done': '#69db7c' },
})

function Themed() {
  const { accent, textSize, reduceMotion } = usePrefs().prefs

  // Mantine sizes everything in rem, so the root font size scales the whole app.
  useEffect(() => {
    document.documentElement.style.fontSize = `${textSize}%`
  }, [textSize])

  const theme = createTheme({
    // Brand: its colours, and Poppins (Modern Era's Google alternative; Avenir Next is the offline fallback).
    colors: brandColors,
    primaryColor: accent in BRAND ? accent : 'cherry',
    autoContrast: true, // dark text on light brand colours (Sky, Lilac)
    defaultRadius: 'md',
    fontFamily: 'Poppins, "Avenir Next", "Segoe UI", system-ui, sans-serif',
    headings: { fontFamily: 'Poppins, "Avenir Next", "Segoe UI", system-ui, sans-serif', fontWeight: '600' },
    respectReducedMotion: true, // follow the OS setting; the switch below forces it
    components: {
      // Every table reads alike: even-width digits so amounts and counts line up, small quiet column headings.
      Table: Table.extend({
        defaultProps: { verticalSpacing: 'xs' },
        styles: {
          table: { fontVariantNumeric: 'tabular-nums' },
          th: { fontSize: 'var(--mantine-font-size-xs)', fontWeight: 600, color: 'var(--mantine-color-dimmed)', textTransform: 'uppercase', letterSpacing: '0.03em' },
        },
      }),
    },
  })
  return (
    <MantineProvider theme={theme} defaultColorScheme="auto" cssVariablesResolver={readableText}>
      {reduceMotion && <style>{'*, *::before, *::after { transition: none !important; animation: none !important; }'}</style>}
      <Notifications />
      <App />
    </MantineProvider>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <PrefsProvider>
      <Themed />
    </PrefsProvider>
  </StrictMode>,
)
