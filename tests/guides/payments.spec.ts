import readXlsxFile from 'read-excel-file/node'
import { test, expect, type Page } from './fixtures.ts'

const tip = (page: Page, name = 'Payments guide') => page.getByRole('dialog', { name, exact: true })
const next = (page: Page, name?: string) => tip(page, name).getByRole('button', { name: /^(Next|Finish)$/ })
const notWrites = (calls: string[]) => calls.filter((call) => /rpc:(import_|finalize_|set_|undo_|export_|delete_|purge_)|blocked-function/.test(call))
const demoCalls = (page: Page) => page.evaluate(() => (window as Window & { __guideDemoCalls?: string[] }).__guideDemoCalls ?? [])

test.beforeEach(async ({ page }) => {
  await page.route('**/*', (route) => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort())
})

async function openFromHelp(page: Page, guide: string) {
  await page.getByRole('button', { name: 'Help', exact: true }).click()
  await page.getByRole('button', { name: `Start ${guide}`, exact: true }).click()
}

test('an empty term explains every step with Next, and the safe example never calls an import RPC', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Not Now', exact: true }).click()
  await openFromHelp(page, 'Payments guide')
  await expect(page.getByRole('tab', { name: 'Payments', exact: true })).toHaveAttribute('aria-selected', 'true')
  await expect(tip(page)).toContainText('The term menu appears after the first class list')
  await expect(tip(page).getByRole('link', { name: 'Practise with sample data' })).toHaveAttribute('href', './training.html')
  await next(page).click()
  await expect(page.locator('[data-guide="upload-offerings"]')).toHaveAttribute('data-guide-highlight', 'true')
  await next(page).click()
  await expect(page.locator('[data-guide="upload-class-list"]')).toHaveAttribute('data-guide-highlight', 'true')
  await next(page).click()
  await tip(page).getByRole('button', { name: 'Open review example' }).click()
  const example = page.getByRole('dialog', { name: 'EXAMPLE — Review upload' })
  await expect(example).toContainText('read-only example')
  await expect(example.locator('[data-guide="review-warnings"]')).toContainText('check the report')
  await expect(tip(page)).toHaveCount(0)
  await example.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(tip(page)).toBeVisible()
  await tip(page).getByRole('button', { name: 'Back', exact: true }).click()
  await expect(tip(page)).toContainText('Class list')
  await next(page).click()
  for (let step = 3; step < 14; step++) {
    await expect(tip(page)).not.toContainText(/not visible|try again/i)
    await expect(tip(page).getByRole('button', { name: 'Skip step' })).toHaveCount(0)
    await next(page).click()
  }
  await expect(tip(page)).toContainText('Ready for safe practice')
  await expect(tip(page).getByRole('link', { name: 'Start practice' })).toHaveAttribute('href', './training.html')
  await tip(page).getByRole('button', { name: 'Done' }).click()
  await page.getByRole('button', { name: 'Payments guide', exact: true }).click()
  await expect(tip(page)).toContainText('Step 1 of 14') // finishing starts it over next time
  await tip(page).getByRole('button', { name: 'Exit', exact: true }).click()
  await expect(tip(page)).toHaveCount(0)
  expect(notWrites(await demoCalls(page))).toEqual([])
})

test('leaving keeps your place: reminder beside Help, then Continue or Start over', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Not Now', exact: true }).click()
  await page.getByRole('button', { name: 'Payments guide', exact: true }).click()
  await next(page).click()
  await next(page).click()
  await expect(tip(page)).toContainText('Step 3 of 14')
  await page.getByRole('tab', { name: 'Courses', exact: true }).click()
  await expect(page.getByRole('tab', { name: 'Courses', exact: true })).toHaveAttribute('aria-selected', 'true')
  await expect(tip(page)).toHaveCount(0)
  const reminder = page.getByRole('region', { name: 'Help reminder' })
  await expect(reminder).toContainText('paused')
  await page.getByRole('button', { name: 'Help', exact: true }).click()
  await page.getByRole('button', { name: 'Continue from step 3 of 14' }).click()
  await expect(page.getByRole('tab', { name: 'Payments', exact: true })).toHaveAttribute('aria-selected', 'true')
  await expect(tip(page)).toContainText('Step 3 of 14')
  await tip(page).getByRole('button', { name: 'Exit', exact: true }).click()
  await expect(reminder).toContainText('paused')
  await page.getByRole('button', { name: 'Payments guide', exact: true }).click()
  await expect(tip(page)).toContainText('Step 3 of 14')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Help', exact: true }).click()
  await page.getByRole('button', { name: 'Start Payments guide over' }).click()
  await expect(tip(page)).toContainText('Step 1 of 14')
})

test('with data, the tip follows each target, never covers it, and the ring is visible', async ({ page }) => {
  await page.goto('/?guide-data=prepared')
  await page.getByRole('button', { name: 'Not Now', exact: true }).click()
  await expect(page.locator('[data-guide="payments-term"]')).toBeVisible()
  await page.getByRole('button', { name: 'Payments guide', exact: true }).click()
  const seen = new Set<string>()
  for (let step = 0; step < 14; step++) {
    await expect(tip(page)).toContainText(`Step ${step + 1} of 14`)
    const target = page.locator('[data-guide-highlight]')
    await expect(target).toHaveCount(1)
    const anchor = await target.getAttribute('data-guide')
    await expect.poll(async () => {
      const t = (await tip(page).boundingBox())!, x = (await target.boundingBox())!
      return t.x + t.width <= x.x || x.x + x.width <= t.x || t.y + t.height <= x.y || x.y + x.height <= t.y
    }, { message: `tip covers ${anchor}` }).toBe(true)
    await expect(target).toBeInViewport()
    const ring = await target.evaluate((element) => ({ overflow: getComputedStyle(element).overflow, border: getComputedStyle(element, '::after').borderTopStyle, tag: element.tagName }))
    expect(ring.overflow, anchor!).toBe('visible')
    expect(ring.border, anchor!).toBe('solid')
    expect(ring.tag, anchor!).not.toBe('INPUT') // ::after does not draw on inputs
    seen.add(anchor!)
    await next(page).click()
  }
  expect(seen.size).toBeGreaterThanOrEqual(11)
  await expect(tip(page)).toContainText('Ready for safe practice')
  expect(notWrites(await demoCalls(page))).toEqual([])
})

test('an underlined word explains itself, without leaving the guide', async ({ page }) => {
  await page.goto('/?guide-data=prepared')
  await page.getByRole('button', { name: 'Not Now', exact: true }).click()
  await page.getByRole('button', { name: 'Payments guide', exact: true }).click()
  await expect(tip(page)).toContainText('Underlined words explain themselves')
  for (let step = 0; step < 4; step++) await next(page).click()
  await expect(tip(page)).toContainText('Step 5 of 14')
  await expect(tip(page)).not.toContainText('Underlined words')
  const word = tip(page).getByRole('button', { name: 'base list', exact: true })
  await word.click()
  const definition = page.getByRole('dialog', { name: 'base list', exact: true })
  await expect(definition).toContainText('Setting it creates Payroll batch 1')
  await expect(definition).toBeInViewport()
  await expect(tip(page)).toContainText('Step 5 of 14')
  await word.focus()
  await page.keyboard.press('Escape') // closes the explanation only
  await expect(definition).toHaveCount(0)
  await expect(tip(page)).toBeVisible()
  await word.click()
  await page.mouse.click(1250, 880) // clicking elsewhere closes it too
  await expect(definition).toHaveCount(0)
  await word.click()
  await next(page).click()
  await expect(definition).toHaveCount(0)
  await expect(tip(page)).toContainText('Step 6 of 14')
  await page.keyboard.press('Escape')
  await expect(tip(page)).toHaveCount(0)
})

test('a step does not underline the word it is about, or the same word twice', async ({ page }) => {
  await page.goto('/?guide-data=prepared')
  await page.getByRole('button', { name: 'Not Now', exact: true }).click()
  await page.getByRole('button', { name: 'Payments guide', exact: true }).click()
  for (let step = 0; step < 5; step++) await next(page).click()
  await expect(tip(page).getByRole('heading')).toHaveText('Set the base list')
  await expect(tip(page).getByRole('button', { name: 'base list', exact: true })).toHaveCount(0)
  await expect(tip(page).getByRole('button', { name: 'registrations', exact: true })).toHaveCount(1)
})

test('Help lists every word, and Practice underlines them too', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Not Now', exact: true }).click()
  await page.getByRole('button', { name: 'Help', exact: true }).click()
  const center = page.getByRole('dialog', { name: 'Help Center' })
  await center.getByRole('button', { name: 'Words used in this app' }).click()
  await expect(center.getByText('The starting list of registrations for a term')).toBeVisible()
  await page.goto('/training.html')
  await page.getByRole('combobox', { name: 'Term', exact: true }).click()
  await page.getByRole('option', { name: 'Fall 2026 — sample term' }).click()
  await page.getByRole('button', { name: 'Load sample Course Offerings' }).click()
  await page.getByRole('button', { name: 'Confirm training import' }).click()
  await page.getByRole('button', { name: 'registrations', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'registrations', exact: true })).toContainText('One student in one course')
})

test('existing base list and archived term are explained without undoing or restoring them', async ({ page }) => {
  await page.goto('/?guide-data=archived')
  await page.getByRole('button', { name: 'Not Now', exact: true }).click()
  await expect(page.locator('[data-guide="payments-term"]')).toBeVisible()
  await page.getByRole('button', { name: 'Payments guide', exact: true }).click()
  for (let step = 0; step < 4; step++) await next(page).click()
  await expect(tip(page)).toContainText('the date is locked')
  await next(page).click()
  await expect(tip(page)).toContainText('starting list of registrations')
  await expect(tip(page)).toContainText('already set')
  await next(page).click()
  await expect(tip(page)).toContainText('archived')
  expect(notWrites(await demoCalls(page))).toEqual([])
})

test('a term first paid outside the app adds the late-registration steps, and the guide still writes nothing', async ({ page }) => {
  await page.goto('/?guide-data=transition')
  await page.getByRole('button', { name: 'Not Now', exact: true }).click()
  const panel = page.locator('[data-guide="payments-late"]')
  await expect(panel).toBeVisible()
  await page.getByRole('button', { name: 'Payments guide', exact: true }).click()
  await expect(tip(page)).toContainText('Step 1 of 16')
  for (let step = 0; step < 6; step++) await next(page).click()
  await expect(tip(page).getByRole('heading')).toHaveText('Late registrations')
  await expect(tip(page)).toContainText('Step 7 of 16')
  await expect(panel).toHaveAttribute('data-guide-highlight', 'true')
  await expect(panel).toBeInViewport()
  await expect(tip(page)).toBeInViewport({ ratio: 1 })
  const overlaps = async () => {
    const t = (await tip(page).boundingBox())!, x = (await panel.boundingBox())!
    return !(t.x + t.width <= x.x || x.x + x.width <= t.x || t.y + t.height <= x.y || x.y + x.height <= t.y)
  }
  await expect.poll(overlaps).toBe(false)
  // What the step describes is really there: one ticked RE student where the course has one more than was paid.
  await panel.getByRole('button', { name: /Late registrations: 1 ticked in 1 course/ }).click()
  await expect(panel).toContainText('paid 2, now 3')
  await expect(panel).toContainText('Casey Fiction')
  await expect(panel.getByRole('button', { name: /Show all 2 courses/ })).toBeVisible()
  await expect(tip(page)).toBeVisible()
  await next(page).click()
  await expect(tip(page).getByRole('heading')).toHaveText('Batch 1 is already paid')
  await expect(tip(page)).toContainText('must not go to Payroll again')
  await expect(page.locator('[data-guide="payments-base-tab"]')).toHaveAttribute('data-guide-highlight', 'true')
  await next(page).click()
  await expect(tip(page).getByRole('heading')).toHaveText('New registrations')
  for (let step = 9; step <= 16; step++) await next(page).click()
  await expect(tip(page)).toContainText('Ready for safe practice')
  expect(notWrites(await demoCalls(page))).toEqual([])
})

test('the pay-period memo leaves out what was already paid outside the app, in the file itself', async ({ page }) => {
  await page.goto('/?guide-data=paid-outside')
  await page.getByRole('button', { name: 'Not Now', exact: true }).click()
  await page.getByRole('tab', { name: 'Payroll memo' }).click()
  const card = page.locator('[data-guide="payments-memo"]')
  await expect(card).toContainText('1 batch (new registrations) · 1 tutor · $89.99')
  await expect(card).toContainText('Leaves out 3 base list registrations already paid outside the app')
  const download = page.waitForEvent('download')
  await card.getByRole('button', { name: 'Download Payroll memo' }).click()
  const file = await (await download).path()
  const [summary] = (await readXlsxFile(file)).filter((sheet) => sheet.sheet === 'Summary')
  const text = JSON.stringify(summary.data)
  expect(text).toContain('River Example')
  expect(text).not.toContain('Jordan Sample') // only in the already-paid base list
  const river = summary.data.find((row) => row[0] === 'River Example')!
  expect(river[2]).toBe(1) // the late student, not the 2 already paid
})

test('only the pay-period memo is called Payroll memo; a batch has Batch detail, and a tutor row has Statement', async ({ page }) => {
  await page.goto('/?guide-data=paid-outside')
  await page.getByRole('button', { name: 'Not Now', exact: true }).click()
  const base = page.getByRole('tabpanel', { name: /Base list/ })
  await expect(base.getByRole('button', { name: /Payroll memo/ })).toHaveCount(0)
  await base.getByRole('button', { name: 'Downloads' }).click()
  const download = page.waitForEvent('download')
  await page.getByRole('menuitem', { name: 'Batch detail (Excel), not for Payroll' }).click()
  expect((await download).suggestedFilename()).toMatch(/^batch-detail-/)
  const statement = page.getByRole('button', { name: 'Download River Example\'s statement' })
  await expect(statement).toHaveText('Statement')
  await page.getByRole('tab', { name: /New registrations/ }).click()
  const fresh = page.getByRole('tabpanel', { name: /New registrations/ })
  await fresh.getByRole('button', { name: 'Downloads' }).click()
  await expect(page.getByRole('menuitem', { name: 'Batch detail (Excel), not for Payroll' })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByRole('tab', { name: 'Payroll memo' }).click()
  await expect(page.getByRole('tabpanel', { name: 'Payroll memo' }).getByRole('button', { name: 'Download Payroll memo' })).toBeVisible()
})

test('the next step points at the right sub-tab and writes nothing', async ({ page }) => {
  await page.goto('/?guide-data=paid-outside')
  await page.getByRole('button', { name: 'Not Now', exact: true }).click()
  await page.getByRole('tab', { name: /New registrations/ }).click()
  await expect(page.getByText('Batch 1 was already paid outside the app. Mark 2 tutors Submitted')).toBeVisible()
  await page.getByRole('button', { name: 'Open base list' }).click()
  await expect(page.getByRole('tab', { name: /Base list/ })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('button', { name: 'Open base list' })).toHaveCount(0) // already there
  expect(notWrites(await demoCalls(page))).toEqual([])
})

test('statement options sit behind one button, and explanations behind the "?"', async ({ page }) => {
  await page.goto('/?guide-data=prepared')
  await page.getByRole('button', { name: 'Not Now', exact: true }).click()
  await expect(page.getByText('Outlook desktop')).toHaveCount(0)
  await page.getByRole('button', { name: 'Statement options' }).click()
  await expect(page.getByText('Outlook desktop')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByText(/· Locked$/)).toBeVisible()
  await expect(page.getByText('Withdrawals on or before')).toHaveCount(0)
})

test('with only the already-paid base list, there is no memo to send', async ({ page }) => {
  await page.goto('/?guide-data=paid-outside-base')
  await page.getByRole('button', { name: 'Not Now', exact: true }).click()
  await page.getByRole('tab', { name: 'Payroll memo' }).click()
  const card = page.locator('[data-guide="payments-memo"]')
  await expect(card).toContainText('Nothing to send to Payroll yet')
  await expect(card).toContainText('Leaves out 3 base list registrations')
  await expect(card.getByRole('button', { name: 'Download Payroll memo' })).toBeDisabled()
})

test('a normal term keeps its base list in the pay-period memo', async ({ page }) => {
  await page.goto('/?guide-data=prepared')
  await page.getByRole('button', { name: 'Not Now', exact: true }).click()
  const card = page.locator('[data-guide="payments-memo"]')
  await expect(card).toContainText('1 batch (base list) · 2 tutors')
  await expect(card).not.toContainText('Leaves out')
})

test('the Courses guide says the memo has to come before the base list', async ({ page }) => {
  await page.goto('/?guide-data=prepared')
  await page.getByRole('button', { name: 'Not Now', exact: true }).click()
  await openFromHelp(page, 'Courses guide')
  for (let step = 0; step < 4; step++) await next(page, 'Courses guide').click()
  await expect(tip(page, 'Courses guide').getByRole('heading')).toHaveText('Import Payroll memo')
  await expect(tip(page, 'Courses guide')).toContainText('before setting the base list')
})

for (const [guide, steps] of [['Courses guide', 7], ['Statistics guide', 3], ['Compare guide', 4], ['Activity guide', 3], ['Messages and Settings guide', 6]] as const) {
  for (const url of ['/', '/?guide-data=prepared']) {
    test(`${guide} runs to the end at ${url}, opens its tab and writes nothing`, async ({ page }) => {
      await page.goto(url)
      await page.getByRole('button', { name: 'Not Now', exact: true }).click()
      await openFromHelp(page, guide)
      for (let step = 1; step <= steps; step++) {
        await expect(tip(page, guide)).toContainText(`Step ${step} of ${steps}`)
        await next(page, guide).click()
      }
      await tip(page, guide).getByRole('button', { name: 'More guides' }).click()
      await expect(page.getByRole('dialog', { name: 'Help Center' })).toBeVisible()
      await expect(tip(page, guide)).toHaveCount(0)
      expect(notWrites(await demoCalls(page))).toEqual([])
    })
  }
}

test('with data, every step of the other guides points at something on screen', async ({ page }) => {
  await page.goto('/?guide-data=prepared')
  await page.getByRole('button', { name: 'Not Now', exact: true }).click()
  for (const [guide, steps] of [['Courses guide', 7], ['Statistics guide', 3], ['Compare guide', 4], ['Activity guide', 3], ['Messages and Settings guide', 6]] as const) {
    await openFromHelp(page, guide)
    for (let step = 1; step <= steps; step++) {
      await expect(tip(page, guide)).toContainText(`Step ${step} of ${steps}`)
      await expect(page.locator('[data-guide-highlight]'), `${guide} step ${step}`).toHaveCount(1)
      await next(page, guide).click()
    }
    await tip(page, guide).getByRole('button', { name: 'Done' }).click()
  }
})
