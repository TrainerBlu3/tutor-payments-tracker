import { test, expect, type Page } from './fixtures.ts'

const tour = (page: Page) => page.getByRole('dialog', { name: 'General tour' })
const tab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true })
const complete = (page: Page) => page.getByRole('region', { name: 'Tour complete' })
const reminder = (page: Page) => page.getByRole('region', { name: 'Help reminder' })
const help = (page: Page) => page.getByRole('button', { name: 'Help', exact: true })
const next = (page: Page) => tour(page).getByRole('button', { name: 'Next', exact: true })

test.beforeEach(async ({ page }) => {
  await page.route('**/*', (route) => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort())
})

async function finish(page: Page) {
  const start = page.getByRole('button', { name: 'Start Tour', exact: true })
  if (await start.isVisible()) await start.click()
  else {
    await help(page).click()
    await page.getByRole('button', { name: 'Restart general tour' }).click()
  }
  for (let step = 0; step < 4; step++) await next(page).click()
  await tour(page).getByRole('button', { name: 'Finish', exact: true }).click()
  await expect(complete(page).getByRole('heading')).toBeFocused()
}

test('Next and Back both open the tab, through detours and Resume', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Start Tour', exact: true }).click()
  await expect(tour(page)).toContainText("This is where you'll prepare tutor payments")
  await expect(tour(page)).toContainText('Step 1 of 5')
  await expect(tour(page).getByRole('button', { name: 'Back', exact: true })).toBeDisabled()
  await next(page).focus()
  await page.keyboard.press('Enter')
  await expect(tab(page, 'Courses')).toHaveAttribute('aria-selected', 'true')
  await expect(tab(page, 'Courses')).toHaveAttribute('data-guide-highlight', 'true')
  await expect(next(page)).toBeFocused() // Enter again carries on
  await expect(next(page)).toBeEnabled()
  await tour(page).getByRole('button', { name: 'Back', exact: true }).click()
  await expect(tab(page, 'Payments')).toHaveAttribute('aria-selected', 'true')
  await expect(tab(page, 'Payments')).toHaveAttribute('data-guide-highlight', 'true')
  await next(page).click()
  await tab(page, 'Activity').click()
  await expect(tour(page).getByRole('heading', { name: 'You opened Activity' })).toBeVisible()
  await expect(tour(page)).toContainText("Let's get back to Courses.")
  await tour(page).getByRole('button', { name: 'Resume tour', exact: true }).click()
  await expect(tab(page, 'Courses')).toHaveAttribute('aria-selected', 'true')
  await expect(tab(page, 'Courses')).toHaveAttribute('data-guide-highlight', 'true')
  await help(page).click()
  await expect(tour(page)).toHaveCount(0)
  await page.getByRole('button', { name: 'Resume current tour' }).click()
  await expect(tab(page, 'Courses')).toHaveAttribute('data-guide-highlight', 'true')
  await expect(tour(page)).toContainText('Step 2 of 5')
})

test('the tour visits all five tabs and its tip never covers the tab or the top of the page', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Start Tour', exact: true }).click()
  for (const name of ['Payments', 'Courses', 'Statistics', 'Compare', 'Activity']) {
    await expect(tab(page, name)).toHaveAttribute('aria-selected', 'true')
    const tip = (await tour(page).boundingBox())!
    const target = (await tab(page, name).boundingBox())!
    expect(tip.y).toBeGreaterThan(target.y + target.height)
    expect(tip.y).toBeGreaterThan(500)
    if (name !== 'Activity') await next(page).click()
  }
  await expect(tour(page).getByRole('button', { name: 'Finish', exact: true })).toBeVisible()
})

test('an underlined word in the tour explains itself, and Escape closes only the explanation', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Start Tour', exact: true }).click()
  await expect(tour(page)).toContainText('Underlined words explain themselves')
  const word = tour(page).getByRole('button', { name: 'class lists', exact: true })
  await word.click()
  const definition = page.getByRole('dialog', { name: 'class lists', exact: true })
  await expect(definition).toContainText('Banner Multi-Class List')
  await page.keyboard.press('Escape')
  await expect(definition).toHaveCount(0)
  await expect(tour(page)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(tour(page)).toHaveCount(0)
})

test('completion leads into the Payments guide, or Help, or nothing, with no false exit message', async ({ page }) => {
  await page.goto('/')
  await finish(page)
  await expect(complete(page).getByRole('button', { name: 'Explore Help', exact: true })).toBeVisible()
  await complete(page).getByRole('button', { name: 'Done', exact: true }).click()
  await expect(complete(page)).toHaveCount(0)
  await expect(reminder(page)).toHaveCount(0)
  await expect(help(page)).toBeFocused()
  await page.reload()
  await expect(page.getByRole('region', { name: 'Welcome to Enrollment Tracker' })).toHaveCount(0)
  await finish(page)
  await complete(page).getByRole('button', { name: 'Explore Help', exact: true }).click()
  await expect(complete(page)).toHaveCount(0)
  await expect(page.getByRole('dialog', { name: 'Help Center' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Resume current tour' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await finish(page)
  await complete(page).getByRole('button', { name: 'Start Payments guide', exact: true }).click()
  await expect(tab(page, 'Payments')).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('dialog', { name: 'Payments guide' })).toContainText('Step 1 of 14')
})

test('Exit reminder stays beside Help, is dismissible, and never takes focus or restarts the tour', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Start Tour', exact: true }).click()
  await page.clock.install()
  await tab(page, 'Payments').focus()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Escape')
  await expect(tour(page)).toHaveCount(0)
  const notice = reminder(page)
  await expect(notice).toBeVisible()
  await expect(tab(page, 'Courses')).toBeFocused()
  await expect(notice).not.toBeFocused()
  await expect(notice).toContainText('Need help later?')
  await expect(notice).toContainText('You can find all your guides here anytime.')
  await expect(help(page)).toHaveAttribute('data-guide-highlight', 'true')
  expect(await help(page).evaluate((element) => getComputedStyle(element).overflow)).toBe('visible')
  expect(await help(page).evaluate((element) => getComputedStyle(element, '::after').borderStyle)).toBe('solid')
  await expect.poll(async () => Math.abs((await notice.boundingBox())!.y - ((await help(page).boundingBox())!.y + (await help(page).boundingBox())!.height))).toBeLessThanOrEqual(20)
  await page.clock.fastForward(8100)
  await expect(notice).toBeVisible()
  await expect(tab(page, 'Courses')).toBeFocused()
  await notice.getByRole('button', { name: 'Dismiss Help reminder' }).focus()
  await page.keyboard.press('Enter')
  await expect(notice).toHaveCount(0)
  await expect(help(page)).toBeFocused()
  await expect(help(page)).not.toHaveAttribute('data-guide-highlight', 'true')

  await help(page).click()
  await expect(page.getByRole('button', { name: 'Resume current tour' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Restart general tour' }).click()
  await tour(page).getByRole('button', { name: 'Exit', exact: true }).focus()
  await page.keyboard.press('Enter')
  await expect(notice).toBeVisible()
  await expect(page.getByRole('region', { name: 'Welcome to Enrollment Tracker' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(notice).toHaveCount(0)
})

for (const colorScheme of ['light', 'dark'] as const) {
  test(`active, keyboard focus and guide target remain distinct in ${colorScheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
    await page.goto('/')
    await page.getByRole('button', { name: 'Start Tour', exact: true }).click()
    const payments = tab(page, 'Payments')
    const courses = tab(page, 'Courses')
    await next(page).click()
    await payments.focus()
    await page.keyboard.press('ArrowRight')
    await courses.hover()
    await expect(courses).toBeFocused()
    await expect(courses).toHaveAttribute('aria-selected', 'true')
    const styles = await courses.evaluate((element) => ({
      focusVisible: element.matches(':focus-visible'), outlineStyle: getComputedStyle(element).outlineStyle,
      outlineColor: getComputedStyle(element).outlineColor, activeColor: getComputedStyle(element).borderBottomColor,
      guideStyle: getComputedStyle(element, '::after').borderTopStyle, guideColor: getComputedStyle(element, '::after').borderTopColor,
      textColor: getComputedStyle(document.body).color, guidePointerEvents: getComputedStyle(element, '::after').pointerEvents,
    }))
    expect(styles.focusVisible).toBe(true)
    expect(styles.outlineStyle).toBe('solid')
    expect(styles.outlineColor).toBe(styles.textColor)
    expect(styles.guideStyle).toBe('solid')
    expect(styles.guideColor).not.toBe(styles.textColor)
    expect(styles.guideColor).not.toBe(styles.activeColor)
    expect(styles.guidePointerEvents).toBe('none')
    await page.keyboard.press('Escape')
    await expect(courses).toBeFocused()
    expect(await courses.evaluate((element) => getComputedStyle(element, '::after').content)).toBe('none')
  })
}

test('completion actions fit narrow screens and remain keyboard reachable', async ({ page }) => {
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 })
    await page.goto('/')
    await expect(help(page)).toBeVisible()
    await finish(page)
    const bounds = (await complete(page).boundingBox())!
    expect(bounds.x).toBeGreaterThanOrEqual(0)
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(width)
    await expect(complete(page).getByRole('button', { name: 'Start Payments guide' })).toBeInViewport()
    await expect(complete(page).getByRole('button', { name: 'Explore Help', exact: true })).toBeInViewport()
    await complete(page).getByRole('button', { name: 'Done', exact: true }).focus()
    await expect(complete(page).getByRole('button', { name: 'Done', exact: true })).toBeInViewport()
    await page.keyboard.press('Enter')
  }
})

test('Back opens the previous route tab from every app section', async ({ page }) => {
  for (const section of ['Payments', 'Courses', 'Statistics', 'Compare', 'Activity']) {
    await page.goto('/')
    await page.getByRole('button', { name: 'Start Tour', exact: true }).click().catch(() => {})
    await expect(tour(page)).toBeVisible()
    await next(page).click()
    await next(page).click() // now at Statistics
    await tab(page, section).click()
    // Opening Compare from Statistics is the next stop, not a detour.
    const previousTab = section === 'Compare' ? 'Statistics' : 'Courses'
    await tour(page).getByRole('button', { name: 'Back', exact: true }).click()
    await expect(tab(page, previousTab)).toHaveAttribute('aria-selected', 'true')
    await expect(tab(page, previousTab)).toHaveAttribute('data-guide-highlight', 'true')
    await expect(tour(page).getByRole('heading', { name: previousTab, exact: true })).toBeVisible()
    await expect(next(page)).toBeEnabled()
    await page.evaluate(() => localStorage.clear())
  }
})

test('guide completion and contextual Help work with 200% text, narrow reflow and Reduced Motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  for (const [width, height, textSize] of [[1280, 900, 200], [640, 450, 100], [320, 844, 200]]) {
    await page.setViewportSize({ width, height })
    await page.goto('/')
    await expect(help(page)).toBeVisible()
    await page.evaluate((size) => { document.documentElement.style.fontSize = `${size}%` }, textSize)
    await finish(page)
    await expect(complete(page).getByRole('heading')).toHaveText("You're all set!")
    const panel = (await complete(page).boundingBox())!
    expect(panel.x).toBeGreaterThanOrEqual(0)
    expect(panel.x + panel.width).toBeLessThanOrEqual(width)
    for (const name of ['Start Payments guide', 'Explore Help', 'Done']) {
      const action = complete(page).getByRole('button', { name, exact: true })
      await action.focus()
      await expect(action).toBeInViewport()
      const bounds = (await action.boundingBox())!
      expect(bounds.x).toBeGreaterThanOrEqual(panel.x)
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(panel.x + panel.width)
    }
    await complete(page).getByRole('button', { name: 'Done', exact: true }).click()
    await help(page).click()
    await page.getByRole('button', { name: 'Restart general tour' }).click()
    await help(page).focus()
    await page.keyboard.press('Escape')
    await expect(reminder(page)).toBeVisible()
    await expect(help(page)).toBeFocused()
    expect(await reminder(page).evaluate((element) => getComputedStyle(element).transitionDuration)).toBe('0s')
    const bounds = (await reminder(page).boundingBox())!
    expect(bounds.x).toBeGreaterThanOrEqual(0)
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(width)
    await page.keyboard.press('Escape')
    await expect(reminder(page)).toHaveCount(0)
  }
})
