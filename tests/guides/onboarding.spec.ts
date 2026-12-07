import { test, expect, type Page } from './fixtures.ts'

const welcome = (page: Page) => page.getByRole('region', { name: 'Welcome to Enrollment Tracker' })
const tour = (page: Page) => page.getByRole('dialog', { name: 'General tour' })
const tab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true })

test.beforeEach(async ({ page }) => {
  // Fail closed: only local page/assets/HMR are allowed. No real account, production API or student data is used.
  await page.route('**/*', (route) => {
    const host = new URL(route.request().url()).hostname
    return host === '127.0.0.1' || host === 'localhost' ? route.continue() : route.abort()
  })
})

test('first visit, Not Now, reload, and Help restart', async ({ page }) => {
  await page.goto('/')
  await expect(welcome(page)).toBeVisible()
  await page.getByRole('button', { name: 'Not Now', exact: true }).click()
  await page.reload()
  await expect(page.getByRole('button', { name: 'Help', exact: true })).toBeVisible()
  await expect(welcome(page)).toHaveCount(0)
  await page.getByRole('button', { name: 'Help', exact: true }).click()
  const center = page.getByRole('dialog', { name: 'Help Center' })
  await expect(center).toBeVisible()
  await expect(center.getByText('Coming later')).toHaveCount(0)
  for (const guide of ['Payments guide', 'Courses guide', 'Statistics guide', 'Compare guide', 'Activity guide', 'Messages and Settings guide']) {
    await expect(center.getByRole('button', { name: `Start ${guide}`, exact: true })).toBeVisible()
  }
  await page.getByRole('button', { name: 'Start general tour' }).click()
  await expect(tour(page)).toBeVisible()
  await expect(tab(page, 'Payments')).toHaveAttribute('data-guide-highlight', 'true')
  await page.getByRole('button', { name: 'Exit', exact: true }).click()
  await expect(tour(page)).toHaveCount(0)
  await expect(tab(page, 'Payments')).toBeFocused()
})

test('real navigation, Back, completion and no repeated invitation', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Start Tour', exact: true }).click()
  await expect(tour(page).getByRole('heading', { name: 'Payments', exact: true })).toBeVisible()
  await tour(page).getByRole('button', { name: 'Next', exact: true }).click()
  await expect(tab(page, 'Courses')).toHaveAttribute('aria-selected', 'true')
  await tour(page).getByRole('button', { name: 'Back', exact: true }).click()
  await expect(tab(page, 'Payments')).toHaveAttribute('aria-selected', 'true')
  // Clicking the next tab directly also advances the tour.
  await tab(page, 'Courses').click()
  await tab(page, 'Statistics').click()
  await tab(page, 'Compare').click()
  await tab(page, 'Activity').click()
  await tour(page).getByRole('button', { name: 'Finish', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Tour complete' })).toBeVisible()
  await page.getByRole('button', { name: 'Done', exact: true }).click()
  await page.reload()
  await expect(page.getByRole('button', { name: 'Help', exact: true })).toBeVisible()
  await expect(welcome(page)).toHaveCount(0)
})

test('a detour explains the current section and waits for a choice', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Start Tour', exact: true }).click()
  await tour(page).getByRole('button', { name: 'Next', exact: true }).click()
  await tab(page, 'Activity').click()
  await expect(tour(page).getByRole('heading', { name: 'You opened Activity' })).toBeVisible()
  await expect(tour(page)).toContainText('history of changes')
  await expect(tour(page).getByRole('button', { name: 'Next', exact: true })).toHaveCount(0)
  await tab(page, 'Statistics').click()
  await tab(page, 'Activity').click()
  await expect(tour(page)).toContainText('already explored Activity')
  await tour(page).getByRole('button', { name: 'Resume tour' }).click()
  await expect(tab(page, 'Courses')).toHaveAttribute('aria-selected', 'true')
  await expect(tour(page).getByRole('button', { name: 'Next', exact: true })).toBeEnabled()
})

test('a hidden tab never traps the user', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Start Tour', exact: true }).click()
  await page.locator('[data-guide="nav-courses"]').evaluate((element) => { (element as HTMLElement).style.display = 'none' })
  await tour(page).getByRole('button', { name: 'Next', exact: true }).click()
  await expect(tour(page).getByRole('button', { name: 'Next', exact: true })).toBeEnabled()
  await page.locator('[data-guide="nav-courses"]').evaluate((element) => { (element as HTMLElement).style.display = '' })
  await expect(tab(page, 'Courses')).toHaveAttribute('data-guide-highlight', 'true')
  await page.keyboard.press('Escape')
  await expect(tour(page)).toHaveCount(0)
})

test('keyboard tabs remain usable and choice is scoped to the signed-in user', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Start Tour', exact: true }).focus()
  await page.keyboard.press('Enter')
  await expect(tour(page)).toBeFocused()
  await tab(page, 'Payments').focus()
  await page.keyboard.press('ArrowRight')
  await expect(tab(page, 'Courses')).toBeFocused()
  await expect(tab(page, 'Courses')).toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('Escape')
  await expect(tour(page)).toHaveCount(0)
  await page.getByRole('button', { name: 'Sample employee' }).click()
  await page.getByRole('menuitem', { name: 'Sign out' }).click()
  await page.getByRole('textbox', { name: 'Username or email' }).fill('another@example.invalid')
  await page.getByLabel(/^Password/).fill('preview-only')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(welcome(page)).toBeVisible()
})

test('preview never loads the production client, SDK or external API', async ({ page }) => {
  const localModules: string[] = []
  const external: string[] = []
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (url.hostname === '127.0.0.1') localModules.push(url.pathname)
    else if (!['fonts.googleapis.com', 'fonts.gstatic.com'].includes(url.hostname)) external.push(url.href)
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'Start Tour', exact: true }).click()
  for (const name of ['Courses', 'Statistics', 'Compare', 'Activity']) await tab(page, name).click()
  await tour(page).getByRole('button', { name: 'Finish', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Tour complete' })).toBeVisible()
  expect(localModules.some((path) => path.includes('/src/lib/supabase.ts') || path.includes('@supabase'))).toBe(false)
  expect(external).toEqual([])
  const calls = await page.evaluate(() => (window as Window & { __guideDemoCalls?: string[] }).__guideDemoCalls ?? [])
  expect(calls.filter((call) => /rpc:(import_|finalize_|set_|undo_|delete_|purge_)/.test(call))).toEqual([])
  expect(calls.some((call) => call.startsWith('blocked-function:'))).toBe(false)
})

test('blocked browser storage does not prevent the tour or Help', async ({ page }) => {
  await page.addInitScript(() => {
    Storage.prototype.setItem = () => { throw new DOMException('Blocked', 'SecurityError') }
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'Not Now', exact: true }).click()
  await page.getByRole('button', { name: 'Help', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Help Center' })).toContainText('cannot save your choice')
  await page.getByRole('button', { name: 'Start general tour' }).click()
  await expect(tour(page)).toBeVisible()
})

test('starting from another tab opens the first stop; Help pauses and resumes', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Not Now', exact: true }).click()
  await tab(page, 'Activity').click()
  await page.getByRole('button', { name: 'Help', exact: true }).click()
  await page.getByRole('button', { name: 'Start general tour' }).click()
  await expect(tab(page, 'Payments')).toHaveAttribute('aria-selected', 'true')
  await expect(tab(page, 'Payments')).toHaveAttribute('data-guide-highlight', 'true')
  await page.getByRole('button', { name: 'Help', exact: true }).click()
  await expect(tour(page)).toHaveCount(0)
  await page.getByRole('button', { name: 'Resume current tour' }).click()
  await expect(tab(page, 'Payments')).toHaveAttribute('data-guide-highlight', 'true')
})

test('tour fits a narrow screen without trapping keyboard focus', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await page.getByRole('button', { name: 'Start Tour', exact: true }).click()
  await expect(tour(page)).toBeVisible()
  const bounds = await tour(page).boundingBox()
  expect(bounds).not.toBeNull()
  expect(bounds!.x).toBeGreaterThanOrEqual(0)
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(390)
  await tour(page).getByRole('button', { name: 'Exit', exact: true }).focus()
  await page.keyboard.press('Enter')
  await expect(tour(page)).toHaveCount(0)
})
