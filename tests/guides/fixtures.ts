import { test as base, expect } from '@playwright/test'

export const test = base.extend({
  page: async ({ page }, run) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await run(page)
    expect(errors, 'The page must not have unhandled JavaScript errors').toEqual([])
  },
})
export { expect }
export type { Page } from '@playwright/test'
