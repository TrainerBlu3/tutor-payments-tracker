export type OnboardingChoice = 'started' | 'skipped' | 'completed'
type StorageReader = Pick<Storage, 'getItem'>
type StorageWriter = Pick<Storage, 'setItem'>

export const guideStorageKey = (userId: string) => `tutor-payments-tracker:guides:v1:${encodeURIComponent(userId)}:general`

// Only the choice is saved, never names, emails, tokens or application data. Storage may be blocked by the browser.
export function readChoice(userId: string, storage: StorageReader): OnboardingChoice | null {
  try {
    const value = storage.getItem(guideStorageKey(userId))
    return value === 'started' || value === 'skipped' || value === 'completed' ? value : null
  } catch { return null }
}

export function saveChoice(userId: string, choice: OnboardingChoice, storage: StorageWriter): boolean {
  try { storage.setItem(guideStorageKey(userId), choice); return true } catch { return false }
}
