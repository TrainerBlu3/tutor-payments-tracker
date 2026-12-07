import { test, expect, type Page } from './fixtures.ts'

test.beforeEach(async ({ page }) => {
  await page.route('**/*', (route) => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort())
})

async function selectTerm(page: Page) {
  await page.getByRole('combobox', { name: 'Term', exact: true }).click()
  await page.getByRole('option', { name: 'Fall 2026 — sample term' }).click()
}

async function loadOfferings(page: Page) {
  await selectTerm(page)
  await page.getByRole('button', { name: 'Load sample Course Offerings' }).click()
  await page.getByRole('button', { name: 'Confirm training import' }).click()
}

// Computed foreground against the first opaque ancestor surface; these text nodes are opaque.
async function contrast(text: ReturnType<Page['getByText']>) {
  return text.evaluate((element) => {
    const rgb = (value: string) => value.match(/[\d.]+/g)!.map(Number)
    let parent: Element | null = element
    let background = 'rgb(255, 255, 255)'
    while (parent) {
      const color = getComputedStyle(parent).backgroundColor
      if (color !== 'transparent' && color !== 'rgba(0, 0, 0, 0)') { background = color; break }
      parent = parent.parentElement
    }
    const luminance = (color: string) => rgb(color).slice(0, 3).reduce((sum, channel, index) => {
      const value = channel / 255
      return sum + (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4) * [0.2126, 0.7152, 0.0722][index]
    }, 0)
    const foreground = luminance(getComputedStyle(element).color)
    const surface = luminance(background)
    return (Math.max(foreground, surface) + 0.05) / (Math.min(foreground, surface) + 0.05)
  })
}

for (const colorScheme of ['light', 'dark'] as const) {
  test(`Help and review controls have names and readable text in ${colorScheme} mode`, async ({ page }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
    await page.goto('/')
    await page.getByRole('button', { name: 'Not Now', exact: true }).click()
    await page.getByRole('button', { name: 'Help', exact: true }).click()
    const help = page.getByRole('dialog', { name: 'Help Center' })
    await expect(help.getByRole('button', { name: 'Close Help Center' })).toBeVisible()
    expect(await contrast(help.getByText('From first upload to Submitted, in the order you do the work. It changes nothing.'))).toBeGreaterThanOrEqual(4.5)
    await help.getByRole('button', { name: 'Close Help Center' }).click()
    await expect(page.getByRole('button', { name: 'Help', exact: true })).toBeFocused()

    await page.goto('/training.html')
    await selectTerm(page)
    await page.getByRole('button', { name: 'Load sample Course Offerings' }).click()
    const review = page.getByRole('dialog')
    await expect(review.getByRole('button', { name: 'Close upload review' })).toBeVisible()
    expect(await contrast(review.getByText('No warnings found.', { exact: true }))).toBeGreaterThanOrEqual(4.5)
    await review.getByRole('button', { name: 'Close upload review' }).click()
    await expect(page.getByRole('button', { name: 'Load sample Class List' })).toHaveCount(0)
    await page.getByRole('button', { name: 'Reset training', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Close reset confirmation' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('button', { name: 'Reset training', exact: true })).toBeFocused()
  })
}

for (const colorScheme of ['light', 'dark'] as const) {
  test(`warning text is readable in ${colorScheme} mode`, async ({ page }) => {
    await page.emulateMedia({ colorScheme })
    await page.goto('/?guide-data=paid-outside')
    await page.getByRole('button', { name: 'Not Now', exact: true }).click({ timeout: 1500 }).catch(() => {})
    await page.getByRole('tab', { name: 'Payroll memo' }).click()
    expect(await contrast(page.getByText(/^Leaves out 3 base list/))).toBeGreaterThanOrEqual(4.5)
    await page.getByRole('tab', { name: 'Courses', exact: true }).click()
    expect(await contrast(page.getByText('no tutor ID').first())).toBeGreaterThanOrEqual(4.5)
  })
}

test('Welcome and completion yield to application dialogs and restore safely', async ({ page }) => {
  await page.goto('/')
  const welcome = page.getByRole('region', { name: 'Welcome to Enrollment Tracker' })
  await expect(welcome).toBeVisible()
  await page.getByRole('button', { name: 'Messages', exact: true }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await expect(welcome).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(welcome).toBeVisible()
  await page.getByRole('button', { name: 'Start Tour', exact: true }).click()
  for (const name of ['Courses', 'Statistics', 'Compare', 'Activity']) await page.getByRole('tab', { name, exact: true }).click()
  await page.getByRole('button', { name: 'Finish', exact: true }).click()
  const complete = page.getByRole('region', { name: 'Tour complete' })
  await expect(complete.getByRole('heading')).toBeFocused()
  await page.getByRole('button', { name: 'Messages', exact: true }).click()
  await expect(complete).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(complete).toBeVisible()
  await expect(complete.getByRole('heading')).toBeFocused()
})

test('a control that disappears mid-guide changes the words, not the buttons, and writes nothing', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Not Now', exact: true }).click()
  await page.getByRole('button', { name: 'Payments guide', exact: true }).click()
  const guide = page.getByRole('dialog', { name: 'Payments guide' })
  await guide.getByRole('button', { name: 'Next', exact: true }).click()
  const offerings = page.locator('[data-guide="upload-offerings"]')
  await expect(offerings).toHaveAttribute('data-guide-highlight', 'true')
  await offerings.evaluate((element) => { element.setAttribute('hidden', '') })
  await expect(guide.getByRole('button', { name: 'Next', exact: true })).toBeVisible()
  await expect(offerings).not.toHaveAttribute('data-guide-highlight', 'true')
  await offerings.evaluate((element) => { element.removeAttribute('hidden') })
  await expect(offerings).toHaveAttribute('data-guide-highlight', 'true')
  await page.keyboard.press('Escape')
  await expect(guide).toHaveCount(0)
  const calls = await page.evaluate(() => (window as Window & { __guideDemoCalls?: string[] }).__guideDemoCalls ?? [])
  expect(calls.filter((call) => /rpc:(import_|set_|undo_|finalize_)|blocked-function/.test(call))).toEqual([])
})

test('training exposes a main heading, read-only progress and moves focus to each new step', async ({ page }) => {
  await page.goto('/training.html')
  await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toHaveText('Prepare a sample term')
  await expect(page.getByRole('progressbar', { name: 'Training progress' })).toHaveAttribute('aria-valuetext', 'Step 1 of 6')
  await expect(page.getByRole('button', { name: /^(1 Term|2 Course Offerings|3 Class List|4 Base list)$/ })).toHaveCount(0)
  await loadOfferings(page)
  await expect(page.getByRole('progressbar', { name: 'Training progress' })).toHaveAttribute('aria-valuetext', 'Step 3 of 6')
  await page.getByRole('button', { name: 'Load sample Class List' }).click()
  await page.getByRole('button', { name: 'Confirm training import' }).click()
  await expect(page.getByRole('heading', { name: 'Set the base list' })).toBeInViewport()
})

test('training reflows at 320px, 390px, and the 640px equivalent of 200% desktop zoom', async ({ page }) => {
  for (const width of [320, 390, 640]) {
    await page.setViewportSize({ width, height: width === 640 ? 450 : 844 })
    await page.goto('/training.html')
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await expect(page.getByRole('link', { name: 'Exit training' })).toBeInViewport()
  }
  await loadOfferings(page)
  await page.getByRole('button', { name: 'Load sample Class List' }).click()
  const review = page.getByRole('dialog')
  await review.getByRole('button', { name: 'Confirm training import' }).focus()
  await expect(review.getByRole('button', { name: 'Confirm training import' })).toBeInViewport()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Load sample Class List' })).toBeFocused()
  await page.setViewportSize({ width: 320, height: 844 })
  const courses = page.getByRole('region', { name: 'Sample courses table' })
  await courses.focus()
  await page.keyboard.press('ArrowRight')
  await expect.poll(() => courses.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0)
  await page.getByRole('button', { name: 'Load sample Class List' }).click()
  await page.getByRole('button', { name: 'Confirm training import' }).click()
  const heading = page.getByRole('heading', { name: 'Set the base list' })
  const header = page.locator('header')
  await expect.poll(async () => (await heading.boundingBox())!.y - ((await header.boundingBox())!.y + (await header.boundingBox())!.height)).toBeGreaterThanOrEqual(0)
})

test('200% text scaling and Reduced Motion preserve keyboard access and completion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/training.html')
  await page.evaluate(() => { document.documentElement.style.fontSize = '200%' })
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).fontSize)).toBe('32px')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await expect(page.getByText('Step 1 of 6 · Term')).toBeVisible()
  await loadOfferings(page)
  const press = async (name: string) => { await page.getByRole('button', { name }).focus(); await page.keyboard.press('Enter') }
  // A dialog takes focus a moment after it opens; moving focus before that would send Enter to its close button.
  const confirm = async () => {
    await page.waitForFunction(() => document.activeElement?.closest('[role="dialog"]'))
    await press('Confirm training import')
  }
  await press('Load sample Class List')
  await expect.poll(() => page.getByRole('dialog').evaluate((element) => getComputedStyle(element).transitionDuration)).toBe('0s')
  await confirm()
  await press('Set as base list')
  await press('Load later Class List')
  await confirm()
  await press('Finalize for Payroll')
  for (const box of await page.getByRole('checkbox').all()) { await box.focus(); await page.keyboard.press('Space') }
  await press('Finish training')
  await expect(page.getByRole('heading', { name: 'Training completed' })).toBeFocused()
  await expect(page.getByRole('link', { name: 'Return to app' })).toBeVisible()

  await page.goto('/')
  await page.getByRole('button', { name: 'Not Now', exact: true }).click()
  await page.getByRole('button', { name: 'Help', exact: true }).focus()
  await page.keyboard.press('Enter')
  const help = page.getByRole('dialog', { name: 'Help Center' })
  await expect.poll(() => help.evaluate((element) => getComputedStyle(element).transitionDuration)).toBe('0s')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Help', exact: true })).toBeFocused()
})
