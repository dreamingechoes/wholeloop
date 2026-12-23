// The text of a published plan comes from the PRD alone, and knows when somebody edited it.
import { describe, expect, it } from 'vitest'
import { parseSlices } from '../../src/plan/initiative.js'
import { scopePlans } from '../../src/plan/scopes.js'
import { parseSpec } from '../../src/plan/spec.js'
import { isEdited, marked, ownPart, replaced } from '../../src/publication/marks.js'
import { localPaths, milestoneText, sliceText } from '../../src/publication/text.js'
import { PRD, SLICES } from '../helpers/scopes.js'

const spec = parseSpec(PRD)
const { slices } = parseSlices(SLICES)
const scopes = scopePlans(spec).map(({ scope }) => scope)
const numbers = new Map([
  ['signup-form', '#11'],
  ['confirm-address', '#12'],
])
const refer = (slice: string) => numbers.get(slice) ?? null
const issue = (name: string) => {
  const index = slices.findIndex(({ slug }) => slug === name)
  return sliceText(spec, 'readers-by-email', { slices, scopes }, index)
}

it('writes the milestone from the goal, the criteria and the measures', () => {
  const { title, text } = milestoneText(spec)
  expect(title).toBe('Follow the site by email')
  expect(text(refer)).toBe(`Readers follow the site by email.

## Acceptance criteria
- A reader can subscribe from any post.
- An address is confirmed before it receives anything.
- Subscribers receive the posts of the week.

## Measures
- \`signup-rate\` (adoption): at least 2%. Window: one week
- \`form-errors\` (guardrail): at most 5%. Window: one day
- \`open-rate\` (adoption): at least 20%. Window: one week`)
})

describe('the text of an issue', () => {
  const lines = (slice: string) => `Type: feat\nInitiative: readers-by-email\nSlice: ${slice}`
  it.each([
    {
      name: 'signup-form',
      has: [
        '## Acceptance criteria\n- [ ] A reader can subscribe from any post.\n\n## Measures',
        '- `signup-rate` (adoption): at least 2%. Window: one week',
        '- `form-errors` (guardrail)',
        '## Flag\nThis slice adds `flag.email-signup`.',
        '## Scope\n`email-signup`: Readers can subscribe from any post.',
      ],
      lacks: ['## Waits for', 'open-rate'],
    },
    {
      name: 'confirm-address',
      has: ['- [ ] An address is confirmed', '## Waits for\n- #11'],
      lacks: ['## Measures', '## Flag'],
    },
    {
      name: 'send-digest',
      has: ['## Waits for\n- Every issue of the scope `email-signup`', '`flag.weekly-digest`'],
      lacks: ['#11', '#12'],
    },
  ])('$name', ({ name, has, lacks }) => {
    const text = issue(name).text(refer)
    for (const part of [...has, 'Part of **Follow the site by email**.', lines(name)])
      expect(text).toContain(part)
    // The problem, the risks and what stays out are for the person who plans.
    for (const part of [...lacks, 'without visiting it', 'typo', 'single author', 'undefined'])
      expect(text).not.toContain(part)
  })

  it('needs no scope, no criteria and no issue for what it waits for', () => {
    const plain = parseSlices('- [ ] one-part (fix): Fix it.\n- [ ] two-part (docs): Tell it.')
    const text = (index: number) =>
      sliceText(spec, 'plain-plan', { slices: plain.slices }, index).text(() => null)
    expect(text(1)).toBe(`Tell it.

Part of **Follow the site by email**.

## Acceptance criteria
- [ ] Tell it.

Type: docs
Initiative: plain-plan
Slice: two-part`)
  })

  it('shortens a long title and keeps the whole sentence in the text', () => {
    const delivers = `${'A reader can subscribe '.repeat(8)}today.`
    const [slice] = parseSlices(`- [ ] long-title (feat): ${delivers}`).slices
    const long = sliceText(spec, 'x', { slices: slice ? [slice] : [] }, 0)
    expect(long.title.length).toBeLessThanOrEqual(121)
    expect(long.title).toMatch(/ \w+…$/)
    expect(long.text(refer)).toContain(delivers)
  })
})

it.each([
  ['Read ~/notes/plan.md first.', ['~/notes/plan.md']],
  ['See `/Users/reader/a b` and (/tmp/x.txt).', ['/Users/reader/a', '/tmp/x.txt']],
  ['Open C:\\Work\\plan.md or file:///srv/plan.md', ['C:\\Work\\plan.md', 'file:///srv/plan.md']],
  ['Kept in /srv/site/src/app.ts, for now.', ['/srv/site/src/app.ts']],
  ['GET /api/home/posts, https://example.com/tmp/a and src/home/x.ts', []],
  ['A ratio of 1/2 and /srv/site-old', []],
])('names the paths of a computer in %j', (text, found) => {
  expect(localPaths(text, ['/srv/site'])).toEqual(found)
})

describe('the part that wl wrote', () => {
  const text = 'It works.\n\n## Acceptance criteria\n- [ ] One.\n- [ ] Two.'
  const body = marked('run-1', 'a-slice', 'Title', text)
  const read = (now: string, title = 'Title') => {
    const own = ownPart(now, 'run-1', 'a-slice')
    return own ? isEdited(title, own) : null
  }
  it.each([
    ['as it was written', body, false],
    ['with text around it', `Hello.\n\n${body}\n\nMore.`, false],
    ['with a ticked criterion', body.replace('- [ ] One', '- [x] One'), false],
    ['saved with other line ends', body.replaceAll('\n', '\r\n'), false],
    ['with a word changed', body.replace('works', 'fails'), true],
    ['without its marks', text, null],
    ['of another run', body.replace('run-1', 'run-2'), null],
    ['of another slice', body.replace('a-slice', 'a-slice-b'), null],
  ])('%s', (_name, now, edited) => {
    expect(read(now)).toBe(edited)
  })

  it('counts a renamed item as edited', () => {
    expect(read(body, 'Another title')).toBe(true)
  })

  it('changes without losing the text around it or the ticks', () => {
    const now = `Before.\n${body.replace('- [ ] One', '- [x] One')}\nAfter.`
    const own = ownPart(now, 'run-1', 'a-slice')
    if (!own) throw new Error('no part')
    const next = replaced(own, 'run-1', 'a-slice', 'New', text.replace('Two', 'Three'))
    expect(next).toMatch(/^Before\.\n<!-- wholeloop/)
    expect(next).toMatch(/-->\nAfter\.$/)
    expect(next).toContain('- [x] One.\n- [ ] Three.')
    expect(read(next, 'New')).toBe(false)
  })
})
