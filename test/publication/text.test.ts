// The text of a published plan comes from the PRD alone, and knows when somebody edited it.
import { describe, expect, it } from 'vitest'
import { criterionLines } from '../../src/plan/criteria.js'
import { parseSlices } from '../../src/plan/initiative.js'
import { scopePlans } from '../../src/plan/scopes.js'
import { parseSpec } from '../../src/plan/spec.js'
import { unansweredQuestions } from '../../src/plan/tracker-questions.js'
import { isEdited, marked, ownPart, replaced } from '../../src/publication/marks.js'
import { localPaths, milestoneText, sliceText } from '../../src/publication/text.js'
import { markdownSection } from '../../src/shared/markdown-headings.js'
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

## Problem
Readers ask for a way to follow the site without visiting it.

## Who it is for
Readers of the site.

## Acceptance criteria
- A reader can subscribe from any post.
- An address is confirmed before it receives anything.
- Subscribers receive the posts of the week.

## Measures
- \`signup-rate\` (adoption): at least 2%. Window: one week
- \`form-errors\` (guardrail): at most 5%. Window: one day
- \`open-rate\` (adoption): at least 20%. Window: one week

## Risks
${spec.sections.get('Risks')?.trim()}

## Out of scope
${spec.sections.get('Out of scope')?.trim()}`)
  // It has no launch, and what does not apply is not a part.
  expect(text(refer)).not.toContain('N/A')
})

describe('the text of an issue', () => {
  const lines = (slice: string) => `Type: feat\nInitiative: readers-by-email\nSlice: ${slice}`
  it.each([
    {
      name: 'signup-form',
      has: [
        '## Acceptance criteria\n- [ ] A reader can subscribe from any post.\n\n## Good to know',
        '- `signup-rate` (adoption): at least 2%. Window: one week',
        '- `form-errors` (guardrail)',
        '- **Flag:** this adds `flag.email-signup`.',
        '- **Scope:** `email-signup`. Readers can subscribe from any post.',
        '**, 1 of 3.',
      ],
      lacks: ['## Waits for', 'open-rate'],
    },
    {
      name: 'confirm-address',
      has: ['- [ ] An address is confirmed', '## Waits for\n- #11'],
      lacks: ['## Measures', '**Flag:**', '**Risk:**', '## Out of scope'],
    },
    {
      name: 'send-digest',
      has: ['## Waits for\n- Every issue of the scope `email-signup`', '`flag.weekly-digest`'],
      lacks: ['#11', '#12'],
    },
  ])('$name', ({ name, has, lacks }) => {
    const text = issue(name).text(refer)
    for (const part of [...has, '## Problem\nReaders ask for a way to', lines(name)])
      expect(text).toContain(part)
    // The risks and the limits of the whole plan are in the milestone.
    for (const part of [...lacks, 'typo', 'single author', 'undefined'])
      expect(text).not.toContain(part)
  })

  it('needs no scope, no criteria and no issue for what it waits for', () => {
    const plain = parseSlices('- [ ] one-part (fix): Fix it.\n- [ ] two-part (docs): Tell it.')
    const text = (index: number) =>
      sliceText(spec, 'plain-plan', { slices: plain.slices }, index).text(() => null)
    expect(text(1)).toBe(`## Problem
Readers ask for a way to follow the site without visiting it.

## What this delivers
Tell it.

## Acceptance criteria
- [ ] Tell it.

Part of **Follow the site by email**, 2 of 2.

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

describe('the context of a slice', () => {
  const own = parseSlices(`- [ ] single-spaces (fix): Titles show one space.
  Covers: acceptance 1
  Why: Copied titles bring repeated spaces.
  Leaves out: Capital letters; punctuation.
  Risk: Code samples must keep their spaces.`)
  const text = (template: string | null = null) =>
    sliceText(spec, 'tidy-titles', { slices: own.slices }, 0, template).text(refer)

  it('goes to its issue', () => {
    expect(own.problems).toEqual([])
    expect(text()).toBe(`## Problem
Copied titles bring repeated spaces.

## What this delivers
Titles show one space.

## Acceptance criteria
- [ ] A reader can subscribe from any post.

## Out of scope
- Capital letters
- punctuation.

## Good to know
- **Risk:** Code samples must keep their spaces.

Part of **Follow the site by email**, 1 of 1.

Type: fix
Initiative: tidy-titles
Slice: single-spaces`)
  })

  it('takes the shape of a team, and loses no part that the template does not name', () => {
    const shaped = text(`<!-- For the team. -->
Ask in the channel of titles.

## Acceptance criteria
<!-- wl fills this in. -->

## Problem

## Measures

## Out of scope
- The admin pages

## Definition of done
- [ ] The guide says it.

## Design
`)
    expect(shaped).toMatch(
      /^Ask in the channel of titles\.\n\n## Acceptance criteria\n- \[ \] A reader/,
    )
    expect([...shaped.matchAll(/^## (.+)$/gm)].map(([, title]) => title)).toEqual([
      ...['Acceptance criteria', 'Problem', 'Out of scope', 'Definition of done', 'Design'],
      ...['What this delivers', 'Good to know'],
    ])
    expect(shaped).toContain('- punctuation.\n\n- The admin pages')
    expect(shaped).toContain('## Design\nNot in the plan.')
    expect(shaped).not.toContain('<!--')
    expect(shaped).toMatch(/1 of 1\.\n\nType: fix\nInitiative: tidy-titles\nSlice: single-spaces$/)
  })

  it('is read as a task by the factory and by a plan, as an earlier issue is', () => {
    const before =
      'It works.\n\n## Acceptance criteria\n- [ ] One.\n\nType: fix\nInitiative: x\nSlice: y-z'
    for (const [body, criteria] of [
      [text(), ['A reader can subscribe from any post.']],
      [before, ['One.']],
    ] as const) {
      expect(criterionLines(markdownSection(body, 'Acceptance criteria') ?? '')).toEqual(criteria)
      expect(body).toMatch(/^Type: fix$/m)
      expect(unansweredQuestions({ id: '1', title: '', body, url: '' }, [])).toEqual([])
    }
  })

  it('goes on in the next line when an editor wrapped it', () => {
    const { slices, problems } = parseSlices(`- [ ] one-part (fix): Fix it.
  Why: The list is hard
    to scan.
  Leaves out: More.
- [ ] two-part (fix): Fix more.`)
    expect(problems).toEqual([])
    expect(slices).toMatchObject([{ why: 'The list is hard to scan.', leavesOut: 'More.' }, {}])
  })

  it.each([
    ['  Why:', 'Slice 1 needs one line with text for Why, or none at all.'],
    ['  Risk: One.\n  Risk: Two.', 'Slice 1 needs one line with text for Risk, or none at all.'],
    ['Leaves out: More.', 'Indent each Leaves out line immediately under the slice it describes.'],
  ])('says what is wrong with %j', (line, problem) => {
    expect(parseSlices(`- [ ] one-part (fix): Fix it.\n${line}`).problems).toContain(problem)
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
