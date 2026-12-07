import assert from 'node:assert/strict'
import { test } from 'node:test'
import { guideStorageKey, readChoice, saveChoice } from './guideStorage.ts'

test('remembers choices independently for each user', () => {
  const values = new Map<string, string>()
  const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value) } }
  assert.equal(readChoice('alice', storage), null)
  for (const choice of ['started', 'skipped', 'completed'] as const) {
    assert.equal(saveChoice('alice', choice, storage), true)
    assert.equal(readChoice('alice', storage), choice)
    assert.equal(readChoice('bob', storage), null)
  }
  assert.notEqual(guideStorageKey('a:b'), guideStorageKey('a%3Ab'))
})

test('blocked or invalid storage does not crash onboarding', () => {
  const blocked = { getItem: () => { throw Error('blocked') }, setItem: () => { throw Error('blocked') } }
  assert.equal(readChoice('alice', blocked), null)
  assert.equal(saveChoice('alice', 'skipped', blocked), false)
  assert.equal(readChoice('alice', { getItem: () => 'not-a-choice' }), null)
})
