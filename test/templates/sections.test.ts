// What a template can ask for, on text alone (#468).
import { describe, expect, it } from 'vitest'
import { prdDraft, prdSections } from '../../src/plan/prd.js'
import { readPrdFields } from '../../src/plan/prd-fields.js'
import { parseSpec, SECTIONS, SUCCESS } from '../../src/plan/spec.js'
import {
  builtInTemplate,
  DOCUMENTS,
  templateProblem,
  unansweredSections,
} from '../../src/templates/sections.js'

const TEMPLATE = `# <Title>

## Goal
## Security
<!-- Who can reach the new data?
     Name every role. -->

## Acceptance criteria
## Checks
`

describe('sections that a template adds', () => {
  const ANSWER = 'The template asks for it: fill it in, or answer N/A — <reason>.'
  it.each([
    ['', `Security is missing. ${ANSWER}`],
    ['## Security\n', `Security is empty. ${ANSWER}`],
    ['## Security\n<!-- Who can reach it?\n  Name them. -->\n', `Security is empty. ${ANSWER}`],
    ['## Security\nNone.\n', `Security is empty. ${ANSWER}`],
    ['## Security\nN/A —\n', `Security is empty. ${ANSWER}`],
    [
      '## Security\nOnly <role> can read it.\n',
      'Security still contains a <placeholder>: "Only <role> can read it.". Text meant literally goes in backticks.',
    ],
    ['## Security\nN/A — the change only moves text.\n', null],
    ['## Security\n<!-- Who can reach it? -->\nOnly the owner.\n', null],
  ])('%j', (text, problem) => {
    expect(unansweredSections('spec', TEMPLATE, parseSpec(`# Title\n\n${text}`))).toEqual(
      problem === null ? [] : [problem],
    )
  })

  it('leaves the built-in sections to their own checks', () => {
    const spec = parseSpec('# Title\n')
    expect(unansweredSections('spec', builtInTemplate('spec'), spec)).toEqual([])
    expect(unansweredSections('prd', builtInTemplate('prd'), spec)).toEqual([])
    expect(unansweredSections('spec', null, spec)).toEqual([])
  })
})

describe('comments', () => {
  it('guide the writer without counting as content, headings or criteria', () => {
    const { sections } = parseSpec(
      '## Goal\nBefore.\n<!-- a --> <!-- b -->\n<!--\n## Hidden\n- [ ] Example\n-->\nAfter.\n',
    )
    expect([...sections.keys()]).toEqual(['Goal'])
    expect(sections.get('Goal')?.split(/\n+/)).toEqual(['Before.', 'After.'])
  })

  it.each([
    '- [ ] The mark stays — checked by command "grep -q \'<!-- footer -->\' index.html"',
    '```html\n<!-- footer -->\n```',
    '<!-- a --> Text that follows.\nMore <!-- b -->',
  ])('stay where they are part of the text: %j', (text) => {
    expect(parseSpec(`## Goal\n${text}\n`).sections.get('Goal')).toBe(text)
  })
})

it('names the sections that wl reads and a template lacks', () => {
  expect(templateProblem('spec', '## Goal\n<!-- ## Checks -->\n')).toBe(
    'it has no ## Acceptance criteria, ## Checks, which wl reads',
  )
  expect(templateProblem('prd', '## Problem\n## Goal\n## Slices\n')).toBe(
    'it has no ## Acceptance, which wl reads',
  )
  expect(templateProblem('pull-request', ' \n')).toBe('it is empty')
  for (const document of DOCUMENTS)
    expect(templateProblem(document, builtInTemplate(document))).toBeUndefined()
})

it('prints the built-in shapes that a plan has without a template', () => {
  const spec = [...parseSpec(builtInTemplate('spec')).sections.keys()]
  expect(spec.filter((name) => name !== SUCCESS)).toEqual([...SECTIONS])
  const draft = parseSpec(prdDraft('new-checkout', '', null, null, null).text)
  expect([...parseSpec(builtInTemplate('prd')).sections]).toEqual([...draft.sections])
})

describe('a PRD that follows a template', () => {
  const PRD = `# <Title>

## Budget
<!-- Who pays, and until when? -->

## Goal
<!-- One outcome. -->

## Problem
## Acceptance
## Slices
## Rollout
<!-- Start small. -->
`
  it('has its order and guidance, with what is already known', () => {
    const { text } = prdDraft('new-checkout', 'Faster signups.', null, null, null, PRD)
    const { sections } = parseSpec(text)
    expect([...sections.keys()]).toEqual([
      'Budget',
      'Goal',
      'Problem',
      'Acceptance',
      'Slices',
      'Rollout',
    ])
    expect(text).toContain('## Budget\n<!-- Who pays, and until when? -->\n')
    expect(sections.get('Goal')).toBe('Faster signups.')
    expect(sections.get('Rollout')).toContain('Flag: flag.<name>')
    expect(text).toContain('<!-- Start small. -->\nFlag: flag.<name>')
  })

  it('keeps every section of an imported document and gains the ones it lacks', () => {
    const imported = '# Checkout\n\n## goal\nFewer timeouts.\n\n## History\nTwo attempts.\n'
    const { text, missing } = prdDraft('new-checkout', '', imported, null, null, PRD)
    const { sections } = parseSpec(text)
    expect(missing).toEqual(['Budget', 'Problem', 'Acceptance', 'Slices', 'Rollout'])
    expect([...sections.keys()]).toEqual([
      'Budget',
      'Goal',
      'Problem',
      'Acceptance',
      'Slices',
      'Rollout',
      'History',
    ])
    expect(sections.get('Goal')).toBe('Fewer timeouts.')
    expect(sections.get('History')).toBe('Two attempts.')
  })

  it('is read like any other once it is written, with its guidance still there', () => {
    const { sections } = parseSpec(`## Measurement plan
<!-- One row for each metric. -->
| Metric | Kind | Baseline | Target | Source | Window | Closing rule |
| --- | --- | --- | --- | --- | --- | --- |
| signup-rate | adoption | not instrumented | at least 3% | metric.signup-rate | one week | close Friday |

## Rollout
<!-- Start small. -->
Flag: flag.new-checkout

| Exposure | Entry | Exit | Rollback |
| --- | --- | --- | --- |
| 10% | Smoke passes | Rate holds | Errors double |
`)
    expect(readPrdFields(sections)).toMatchObject({
      metrics: [{ metric: 'signup-rate', target: 'at least 3%' }],
      rollout: { flag: 'flag.new-checkout', steps: [{ exposure: 10 }] },
      problems: [],
    })
  })

  it('asks only for the built-in sections that it keeps', () => {
    expect(prdSections(PRD)).toEqual(['Problem', 'Goal', 'Acceptance', 'Rollout', 'Slices'])
  })
})
