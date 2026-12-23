// The output of a routine is judged whole, before any proposal reaches the records.
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { hasCriteria, parseItems, writtenType } from '../../src/maintenance/items.js'
import { recordOf } from '../../src/maintenance/routines.js'
import { parseCriterion } from '../../src/plan/criteria.js'
import { maintained } from './fixture.js'

const item = { id: '@scope/pkg-1.2.3+build', title: 'Update pkg', body: 'It is behind.' }
const other = { ...item, id: 'licenses/2026' }

it.each([
  ['a list', JSON.stringify([item, other]), [item, other]],
  ['lines', `${JSON.stringify(item)}\n\n${JSON.stringify(other)}\n`, [item, other]],
  ['nothing', '\n', []],
  ['an empty list', '[]', []],
  ['the same item twice', JSON.stringify([item, item]), [item]],
  ['no link', JSON.stringify([{ ...item, url: null }]), [item]],
  [
    'a link and unknown fields',
    JSON.stringify([{ ...item, url: 'https://example.com/a', severity: 'low' }]),
    [{ ...item, url: 'https://example.com/a' }],
  ],
])('reads %s', (_name, text, expected) => {
  expect(parseItems(text)).toEqual(expected)
})

it.each([
  ['text', 'Nothing to do.', /a JSON list, or one JSON object per line/],
  ['a cut line', `${JSON.stringify(item)}\n{"id":`, /a JSON list, or one JSON object per line/],
  ['a null entry', '[null]', /^Item number 1 needs a stable id/],
  ['an id with spaces', JSON.stringify([item, { ...item, id: 'a b' }]), /^Item number 2 needs/],
  ['an id like an option', JSON.stringify([{ ...item, id: '--json' }]), /needs a stable id/],
  ['no title', JSON.stringify([{ ...item, title: ' ' }]), /needs a title in one line/],
  ['a long title', JSON.stringify([{ ...item, title: 'a\nb' }]), /needs a title in one line/],
  ['no body', JSON.stringify([{ ...item, body: '' }]), /needs a body with its evidence/],
  ['a local link', JSON.stringify([{ ...item, url: 'file:///a' }]), /needs an HTTP link/],
  ['one id for two items', JSON.stringify([item, { ...item, title: 'Other' }]), /appears twice/],
])('refuses %s', (_name, text, reason) => {
  expect(parseItems(text)).toMatch(reason)
})

it('finds the type and the criteria that a policy needs', () => {
  const body = 'Type: Chore\r\n\n## Acceptance criteria\n- [ ] It works — checked by test "works"\n'
  expect(writtenType(body)).toBe('chore')
  expect(writtenType('The type: chore')).toBeUndefined()
  expect(hasCriteria(body)).toBe(true)
  expect(hasCriteria('## Acceptance criteria\nNone yet.\n')).toBe(false)
})

it('runs the routine of the extending guide, whose criterion a check can use', async () => {
  const guide = readFileSync('docs/extending.md', 'utf8')
  const script = /```js\n(import [\s\S]+?)```/.exec(
    guide.slice(guide.indexOf('## Write a maintenance routine')),
  )?.[1]
  const marked = (date: string) => `// Remove after ${date}: the old titles.\n`
  const f = maintained({
    'scripts/expired.mjs': script ?? '',
    'src/old.js': `\n${marked('2020-01-31')}`,
    'src/new.js': marked('2999-01-31'),
  })
  await f.bind('node scripts/expired.mjs', 'expired')
  const read = await f.wl('maintain', '--json')
  expect(read.code, read.out).toBe(0)
  expect(read.json().routines[0].open).toMatchObject([
    { id: 'src/old.js-2020-01-31', title: 'Remove the temporary code in src/old.js' },
  ])
  const body = recordOf(f.place, 'expired')?.items[0]?.body ?? ''
  expect(body).toContain('Line 2 of `src/old.js`')
  expect(writtenType(body)).toBe('refactor')
  const criterion = parseCriterion(body.split('- [ ] ')[1]?.trim() ?? '')
  expect(JSON.stringify(criterion)).toContain("! grep -n 'after 2020-01-31' src/old.js")
})
