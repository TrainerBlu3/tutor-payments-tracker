import { test, expect, type Page } from './fixtures.ts'

async function selectTerm(page: Page) {
  await page.getByRole('combobox', { name: 'Term', exact: true }).click()
  await page.getByRole('option', { name: 'Fall 2026 — sample term' }).click()
}
async function selectSample(page: Page, name: string) {
  await page.getByRole('combobox', { name: 'Class List sample' }).click()
  await page.getByRole('option', { name }).click()
}
async function loadOfferings(page: Page) {
  await selectTerm(page)
  await page.getByRole('button', { name: 'Load sample Course Offerings' }).click()
  await page.getByRole('button', { name: 'Confirm training import' }).click()
}
async function completeAfterOfferings(page: Page) {
  await page.getByRole('button', { name: 'Load sample Class List' }).click()
  await page.getByRole('button', { name: 'Confirm training import' }).click()
  await page.getByRole('button', { name: 'Set as base list' }).click()
  await page.getByRole('button', { name: 'Load later Class List' }).click()
  await page.getByRole('button', { name: 'Confirm training import' }).click()
  await page.getByRole('button', { name: 'Finalize for Payroll' }).click()
  for (const box of await page.getByRole('checkbox').all()) await box.check()
  await page.getByRole('button', { name: 'Finish training' }).click()
}
test.beforeEach(async ({ page }) => {
  await page.route('**/*', (route) => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort())
})

test('the whole term in practice: review, cancel, base list, new registrations, Submitted, repeat', async ({ page }) => {
  await page.goto('/training.html')
  await expect(page).toHaveTitle(/TRAINING/)
  await expect(page.getByRole('button', { name: 'Load sample Course Offerings' })).toHaveCount(0) // one step at a time
  await selectTerm(page)
  await page.getByRole('button', { name: 'Load sample Course Offerings' }).click()
  await expect(page.getByRole('dialog', { name: 'TRAINING — Review Course Offerings' })).toContainText('2 courses')
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Load sample Class List' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Load sample Course Offerings' }).click()
  await page.getByRole('button', { name: 'Confirm training import' }).click()
  await page.getByRole('button', { name: 'Load sample Class List' }).click()
  await expect(page.getByRole('dialog', { name: 'TRAINING — Review Class List' })).toContainText('3 registrations')
  await page.getByRole('button', { name: 'Confirm training import' }).click()
  await expect(page.getByText('TRAIN-STUDENT-01', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Set as base list' }).click()
  await page.getByRole('button', { name: 'Load later Class List' }).click()
  await page.getByRole('button', { name: 'Confirm training import' }).click()
  await expect(page.getByRole('region', { name: 'New registrations table' })).toContainText('TRAIN-STUDENT-04')
  await expect(page.getByRole('region', { name: 'New registrations table' })).not.toContainText('TRAIN-STUDENT-01')
  await expect(page.getByText(/Sam Sample dropped after the baseline/)).toBeVisible()
  await page.getByRole('button', { name: 'Finalize for Payroll' }).click()
  await expect(page.getByRole('button', { name: 'Finish training' })).toBeDisabled()
  for (const box of await page.getByRole('checkbox').all()) await box.check()
  await page.getByRole('button', { name: 'Finish training' }).click()
  await expect(page.getByRole('region', { name: 'Training completed' })).toContainText('No real data')
  await page.getByRole('button', { name: 'Repeat training' }).click()
  await expect(page.getByRole('combobox', { name: 'Term', exact: true })).toBeVisible()
  await expect(page.getByText('TRAIN-STUDENT-01', { exact: true })).toHaveCount(0)
})

test('warning and malformed samples recover without losing confirmed offerings', async ({ page }) => {
  await page.goto('/training.html')
  await loadOfferings(page)
  await selectSample(page, 'Wrong report — practise recovering from an error')
  await page.getByRole('button', { name: 'Load sample Class List' }).click()
  await expect(page.getByRole('alert').filter({ hasText: 'Could not read the sample' })).toContainText('Nothing was saved')
  await selectSample(page, 'Warning sample — one course missing')
  await page.getByRole('button', { name: 'Load sample Class List' }).click()
  const review = page.getByRole('dialog', { name: 'TRAINING — Review Class List' })
  await expect(review.locator('[data-guide="review-warnings"]')).toContainText('DEMO 200 D11')
  await review.getByRole('button', { name: 'Confirm training import' }).click()
  await expect(page.getByRole('alert').filter({ hasText: 'Warnings to review' })).toContainText('report’s filters')
  await page.getByRole('button', { name: 'Reset training', exact: true }).click()
  await page.getByRole('button', { name: 'Keep practising' }).click()
  await expect(page.getByText('TRAIN-STUDENT-01', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Reset training', exact: true }).click()
  await page.getByRole('button', { name: 'Reset sample data' }).click()
  await expect(page.getByRole('combobox', { name: 'Term', exact: true })).toBeVisible()
})

test('training makes zero external requests and never loads a live or preview client', async ({ page }) => {
  const external: string[] = []
  const modules: string[] = []
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (url.hostname !== '127.0.0.1') external.push(url.href)
    else modules.push(url.pathname)
  })
  // A saved account and production-looking settings must not affect the separate training entry.
  await page.addInitScript(() => { localStorage.setItem('sb-fake-auth-token', JSON.stringify({ access_token: 'fake-test-token' })) })
  await page.goto('/training.html')
  await loadOfferings(page)
  await completeAfterOfferings(page)
  expect(external).toEqual([])
  expect(modules.filter((path) => /supabase|guideDemoSupabase|src\/payments\/|src\/App\.tsx|src\/main\.tsx/i.test(path))).toEqual([])
  expect(await page.evaluate(() => (window as Window & { __guideDemoCalls?: string[] }).__guideDemoCalls)).toBeUndefined()
  await expect(page.locator('header')).toContainText('TRAINING')
  await page.reload()
  await expect(page.getByRole('combobox', { name: 'Term', exact: true })).toBeVisible()
})

test('keyboard review, safe Escape, and narrow training layout', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/training.html')
  await selectTerm(page)
  const load = page.getByRole('button', { name: 'Load sample Course Offerings' })
  await load.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(load).toBeFocused()
  await expect(page.getByRole('link', { name: 'Exit training' })).toBeInViewport()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test('Help launches training by full navigation and Exit returns to the local app', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Help', exact: true }).click()
  await page.getByRole('link', { name: 'Start Payments Practice' }).click()
  await expect(page).toHaveURL(/training\.html/)
  await expect(page.locator('header')).toContainText('TRAINING')
  await page.getByRole('link', { name: 'Exit training' }).click()
  await expect(page.getByRole('button', { name: 'Help', exact: true })).toBeVisible()
})

test('normal production build also serves training without the SDK, secrets or external requests', async ({ page }) => {
  const external: string[] = []
  const violations: string[] = []
  await page.exposeFunction('reportTrainingViolation', (uri: string) => violations.push(uri))
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (event) => {
      const report = (window as Window & { reportTrainingViolation: (uri: string) => void }).reportTrainingViolation
      report(event.blockedURI)
    })
  })
  page.on('request', (request) => { if (new URL(request.url()).hostname !== '127.0.0.1') external.push(request.url()) })
  await page.goto('http://127.0.0.1:5176/training.html')
  await loadOfferings(page)
  await completeAfterOfferings(page)
  await expect(page.getByRole('region', { name: 'Training completed' })).toBeVisible()
  expect(external).toEqual([])
  expect(violations).toEqual([])
})
