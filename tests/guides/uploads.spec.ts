import writeXlsxFile from 'write-excel-file/node'
import { test, expect, type Page } from './fixtures.ts'

// A real .xlsx in the Multi-Class List layout, with dates, so only the new check can refuse it. All values are fictional.
async function classList(term: string) {
  const rows = [
    ['TRAINING Multi-Class List (Data as of 27-Sep-2026 07:00:00 AM)'],
    ['Term', 'CRN', 'Subj', 'Number', 'Course Title', 'Section', 'Student ID', 'First Name', 'Last Name', 'Email', 'Registration Code', 'Start Date', 'End Date'],
    [term, 'TRAIN-CRN-01', 'DEMO', '100', 'Sample Course One', 'D11', 'TRAIN-STUDENT-01', 'Alex', 'Example', 'alex@example.invalid', 'RE', '2026-09-09', '2026-12-18'],
    [term, 'TRAIN-CRN-02', 'DEMO', '200', 'Sample Course Two', 'D11', 'TRAIN-STUDENT-03', 'Taylor', 'Fiction', 'taylor@example.invalid', 'RE', '2026-09-09', '2026-12-18'],
  ]
  const buffer = await writeXlsxFile(rows.map((row) => row.map((value) => ({ value })))).toBuffer()
  return { name: `class-list-${term}.xlsx`, mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer }
}
async function uploadClassList(page: Page, term: string) {
  const chooser = page.waitForEvent('filechooser')
  await page.locator('[data-guide="upload-class-list"]').click()
  await (await chooser).setFiles(await classList(term))
}
const imports = (page: Page) => page.evaluate(() => ((window as Window & { __guideDemoCalls?: string[] }).__guideDemoCalls ?? []).filter((call) => call.includes('import_')))
const offerings = (page: Page) => page.locator('[data-guide="upload-offerings"]')
const list = (page: Page) => page.locator('[data-guide="upload-class-list"]')

test.beforeEach(async ({ page }) => {
  await page.route('**/*', (route) => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort())
})

test('Course offerings comes first and is numbered, and the status says what to do next', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Not Now', exact: true }).click()
  const top = (await offerings(page).boundingBox())!.y
  expect(top).toBeLessThan((await list(page).boundingBox())!.y)
  await expect(page.getByText('1. Course offerings')).toBeVisible()
  await expect(page.getByText('2. Class list')).toBeVisible()
  await expect(page.getByText('Upload this first', { exact: true })).toBeVisible()
  await expect(page.getByText('After Course offerings', { exact: true })).toBeVisible()
})

test('once offerings exist, step 1 shows as done even though there is no term yet', async ({ page }) => {
  await page.goto('/?guide-data=offerings')
  await page.getByRole('button', { name: 'Not Now', exact: true }).click()
  await expect(page.getByText('2 courses for Fall 2026', { exact: true })).toBeVisible()
  await expect(page.getByText('Upload next for Fall 2026', { exact: true })).toBeVisible()
})

test('a term with both reports shrinks to one line, and the numbered steps go away', async ({ page }) => {
  await page.goto('/?guide-data=prepared')
  await page.getByRole('button', { name: 'Not Now', exact: true }).click()
  await expect(page.getByText('Course offerings: 2 courses', { exact: true })).toBeVisible()
  await expect(page.getByText(/^Class list: October 14/)).toBeVisible()
  await expect(page.getByText('1. Course offerings')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Upload class list', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Upload offerings', exact: true })).toBeVisible()
})

test('an empty term shows only the first step: no statement options, sub-tabs or memo', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Not Now', exact: true }).click()
  await expect(page.getByText('1. Course offerings')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Statement options' })).toHaveCount(0)
  await expect(page.getByRole('tab', { name: 'Payroll memo' })).toHaveCount(0)
  await expect(page.getByText('Download Payroll memo')).toHaveCount(0)
})

test('other tabs with no class lists show one sentence and no controls', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Not Now', exact: true }).click()
  const message = page.getByText('No class lists yet. Upload one on the Payments tab.')
  await page.getByRole('tab', { name: 'Courses', exact: true }).click()
  await expect(message).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Search' })).toHaveCount(0)
  await expect(page.getByText(/^Brightspace/)).toHaveCount(0)
  await page.getByRole('tab', { name: 'Statistics', exact: true }).click()
  await expect(message).toBeVisible()
  await expect(page.getByRole('radiogroup', { name: 'Show as' })).toHaveCount(0)
  await page.getByRole('tab', { name: 'Compare', exact: true }).click()
  await expect(message).toBeVisible()
  await expect(page.getByText('Brightspace scans')).toHaveCount(0)
  await expect(page.getByLabel('Earlier class list')).toHaveCount(0)
})

test('with data, those controls are all back', async ({ page }) => {
  await page.goto('/?guide-data=prepared')
  await page.getByRole('button', { name: 'Not Now', exact: true }).click()
  await page.getByRole('tab', { name: 'Courses', exact: true }).click()
  await expect(page.getByRole('textbox', { name: 'Search' })).toBeVisible()
  await expect(page.getByText(/^Brightspace/)).toBeVisible()
  await page.getByRole('tab', { name: 'Compare', exact: true }).click()
  await expect(page.getByText('Brightspace scans')).toBeVisible()
  await expect(page.getByLabel('Earlier class list').first()).toBeVisible()
})

test('a class list with no offerings is refused: no way to upload anyway, and nothing is sent', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Not Now', exact: true }).click()
  await uploadClassList(page, '202630')
  const stop = page.getByRole('dialog', { name: 'Upload Course offerings first' })
  await expect(stop).toContainText('There are no Course offerings for Fall 2026 yet')
  await expect(stop).toContainText('Nothing was saved')
  await expect(stop.getByRole('button', { name: /^upload/i })).toHaveCount(0)
  await stop.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(stop).toHaveCount(0)
  expect(await imports(page)).toEqual([])
})

test('offerings for another term do not count: the check follows the file, not the screen', async ({ page }) => {
  await page.goto('/?guide-data=prepared')
  await page.getByRole('button', { name: 'Not Now', exact: true }).click()
  await expect(page.getByText('Course offerings: 2 courses', { exact: true })).toBeVisible()
  await uploadClassList(page, '202710')
  await expect(page.getByRole('dialog', { name: 'Upload Course offerings first' })).toContainText('Winter 2027')
  expect(await imports(page)).toEqual([])
})

test('a class list whose term has offerings reaches the normal review', async ({ page }) => {
  await page.goto('/?guide-data=offerings')
  await page.getByRole('button', { name: 'Not Now', exact: true }).click()
  await uploadClassList(page, '202630')
  const review = page.getByRole('dialog', { name: 'Upload this class list?' })
  await expect(review).toContainText('2 registrations in 2 DE courses')
  await expect(review).not.toContainText('Nothing was saved')
  await expect(review.getByRole('button', { name: 'Upload', exact: true })).toBeVisible()
  await review.getByRole('button', { name: 'Cancel', exact: true }).click()
  expect(await imports(page)).toEqual([])
})
