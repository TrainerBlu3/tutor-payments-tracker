import assert from 'node:assert/strict'
import { test } from 'node:test'
import { glossary, splitTerms } from './glossary.ts'
import { topicGuides } from './topicGuides.ts'

const marked = (text: string, title?: string) => splitTerms(text, title).flatMap((part) => typeof part === 'string' ? [] : [part.text])

test('the text comes back unchanged, with terms picked out', () => {
  const text = 'Set the base list, then finalize the next batch.'
  assert.equal(splitTerms(text).map((part) => typeof part === 'string' ? part : part.text).join(''), text)
  assert.deepEqual(marked(text), ['base list', 'finalize', 'batch'])
})

test('a word is marked once per text', () => {
  assert.deepEqual(marked('The base list is set. Later lists use the base list.'), ['base list'])
  assert.deepEqual(marked('A batch, then batches.'), ['batch'])
})

test('the longest name wins, and capitals do not matter', () => {
  assert.deepEqual(marked('Payroll batch 1'), ['Payroll batch'])
  assert.equal((splitTerms('Payroll batch 1')[0] as { entry: { name: string } }).entry.name, 'Payroll batch')
  assert.deepEqual(marked('the Baseline Date'), ['Baseline Date'])
  assert.deepEqual(marked('late registrations'), ['late registrations'])
})

test('only whole words count', () => {
  assert.deepEqual(marked('reclaim the memorial re-registered baselines'), [])
})

test('words in the step title are left alone', () => {
  assert.deepEqual(marked('The base list is the starting set of registrations.', 'Set the base list'), ['registrations'])
})

test('every word has a real explanation, and none is listed twice', () => {
  const forms = glossary.flatMap((entry) => entry.forms.map((form) => form.toLowerCase()))
  assert.equal(new Set(forms).size, forms.length)
  for (const entry of glossary) assert.ok(entry.definition.length > 20 && entry.forms.length > 0, entry.name)
})

test('steps that describe a term in a particular state still explain the word they lead with', () => {
  const steps = topicGuides.payments.steps
  const prepared = { hasTerm: true, hasBase: true, archived: true, paidOutside: false }
  const baseline = steps.find((step) => step.title === 'Baseline date')!.adapt!(prepared)!
  assert.match(baseline, /the date .*stable/i)
  assert.match(baseline, /locked/)
  const base = steps.find((step) => step.title === 'Set the base list')!.adapt!(prepared)!
  assert.match(base, /starting list of registrations/)
  assert.match(base, /already set/)
  const fresh = steps.find((step) => step.title === 'New registrations')!.adapt!(prepared)!
  assert.match(fresh, /not in any earlier batch/)
  assert.match(fresh, /archived/)
})
