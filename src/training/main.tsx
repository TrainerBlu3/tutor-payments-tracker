import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { MantineProvider, createTheme } from '@mantine/core'
import '@mantine/core/styles.css'
import { brandColors } from '../lib/brand.ts'
import TrainingApp from './TrainingApp.tsx'

const theme = createTheme({ colors: brandColors, primaryColor: 'cherry', autoContrast: true, defaultRadius: 'lg',
  fontFamily: '"Segoe UI", system-ui, sans-serif', respectReducedMotion: true })
createRoot(document.getElementById('root')!).render(
  <StrictMode><MantineProvider theme={theme} defaultColorScheme="auto"><TrainingApp /></MantineProvider></StrictMode>,
)
