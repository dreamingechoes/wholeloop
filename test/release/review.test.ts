// Release notes say what the reviewer confirmed, and read without the work folder (#98).
import { describe, expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { confirmations, readableEvidence, verifiedLines } from '../../src/release/review.js'
import type { CriterionResult } from '../../src/state/events.js'
import { findRun } from '../../src/state/runs.js'
import { readRun } from '../../src/state/store.js'
import { committedBuild, SLUG, SPEC } from '../helpers/flow.js'

const person = (text: string): CriterionResult => ({
  text,
  status: 'person',
  evidence: 'for the person, at 375px',
})
const OPEN = [person('It reads well'), person('It fits on one line')]
const body = (...boxes: string[]) =>
  ['## Acceptance criteria', '### For the reviewer', ...boxes, '', '## Checks', '- [ ] Other'].join(
    '\n',
  )

describe('confirmations', () => {
  it.each<[string, string | null, [boolean, string | undefined][]]>([
    [
      'ticked and unticked boxes',
      body(
        '- [x] It reads well — for the person, at 375px',
        '- [ ] It fits on one line — for the person, at 375px',
      ),
      [
        [true, undefined],
        [false, undefined],
      ],
    ],
    [
      'an upper-case tick',
      body('- [X] It reads well — x', '- [X] It fits on one line — x'),
      [
        [true, undefined],
        [true, undefined],
      ],
    ],
    [
      'a criterion missing from the body',
      body('- [x] It reads well — x'),
      [
        [true, undefined],
        [false, 'it is no longer in the pull request body'],
      ],
    ],
    [
      'a box outside the reviewer section',
      body('- [x] It reads well — x').replace('- [ ] Other', '- [x] It fits on one line — x'),
      [
        [true, undefined],
        [false, 'it is no longer in the pull request body'],
      ],
    ],
    [
      'a body gh did not return',
      null,
      [
        [false, 'the pull request body could not be read'],
        [false, 'the pull request body could not be read'],
      ],
    ],
  ])('%s', (_name, text, expected) => {
    expect(confirmations(OPEN, text).map((item) => [item.confirmed, item.reason])).toEqual(expected)
  })
})

describe('evidence a teammate can read', () => {
  it('names a work-folder script instead of its path, and keeps other commands', () => {
    expect(readableEvidence('command "node .wholeloop/work/x/check.mjs" exited 0 in 0.1s')).toBe(
      'a check script kept with the spec exited 0 in 0.1s',
    )
    expect(readableEvidence('command `node -e "x"` exited 0')).toBe(
      'command `node -e "x"` exited 0',
    )
    expect(readableEvidence('command "npm run build" exited 0 in 11.1s')).toBe(
      'command "npm run build" exited 0 in 11.1s',
    )
  })

  it('lists criteria that shared one command together, on exact text', () => {
    const shared = 'command "node .wholeloop/work/x/check.mjs"'
    expect(
      verifiedLines([
        {
          text: 'Every row is exported; headers too',
          status: 'passed',
          evidence: `${shared} exited 0 in 0.1s`,
        },
        {
          text: 'Each total matches the ledger',
          status: 'passed',
          evidence: `${shared}: same result as criterion 1`,
        },
        { text: 'It reads well', status: 'person', evidence: 'for the person' },
        {
          text: 'Empty files export a header',
          status: 'passed',
          evidence: `${shared}: same result as criterion 1`,
        },
        {
          text: 'The build succeeds',
          status: 'passed',
          evidence: 'command "npm run build" exited 0',
        },
      ]),
    ).toEqual([
      '- Verified by a check script kept with the spec, which exited 0 in 0.1s:',
      '  - Every row is exported; headers too',
      '  - Each total matches the ledger',
      '  - Empty files export a header',
      '- The build succeeds — command "npm run build" exited 0',
    ])
  })
})

describe('wl release', () => {
  const PERSON = 'The title reads well on the dashboard'
  const spec = SPEC.replace(
    '## Out of scope',
    '- [ ] The title reads well on the dashboard — checked by the person\n\n## Out of scope',
  )
  const view = (reviewer: string | null) =>
    JSON.stringify({
      state: 'MERGED',
      title: 'fix(titles): collapse repeated spaces',
      url: 'https://github.com/example/fixture/pull/7',
      mergedAt: '2026-12-01T09:30:00Z',
      mergeCommit: { oid: 'abcdef1234567890' },
      ...(reviewer === null
        ? {}
        : { body: `### For the reviewer\n- [${reviewer}] ${PERSON} — for the person\n` }),
    })

  it('shows a ticked box as confirmed, with no warning', async () => {
    const { io, store, repo } = await committedBuild({ spec })
    expect(await run(['pr', SLUG], io())).toBe(0)
    const out = io({ FAKE_GH_VIEW: view('x') })
    expect(await run(['release', SLUG], out)).toBe(0)
    const text = out.stdout.join('\n')
    expect(text).toContain(`## Confirmed by the reviewer\n- ${PERSON}`)
    expect(text).not.toContain('Warning:')
    const recorded = readRun(store, findRun(store, repo, SLUG)?.id ?? '').at(-1)
    expect(recorded).toMatchObject({ type: 'pr.merged', confirmed: [PERSON] })
    const learn = io({ FAKE_GH_VIEW: view(' ') })
    expect(await run(['learn', SLUG], learn)).toBe(0)
    expect(learn.stdout.join('\n').split('\n').slice(0, 3)).toEqual([
      'Confirmed by the reviewer before the merge:',
      `- ${PERSON}`,
      'The spec says nothing about how to tell whether the change succeeded.',
    ])
    const json = io({ FAKE_GH_VIEW: view(' ') })
    expect(await run(['learn', SLUG, '--json'], json)).toBe(0)
    expect(JSON.parse(json.stdout.join('')).confirmed).toEqual([PERSON])
  })

  it.each([
    [' ', ''],
    [null, ' (the pull request body could not be read)'],
  ])('warns when a box is %s, and says so in JSON', async (reviewer, reason) => {
    const { io } = await committedBuild({ spec })
    expect(await run(['pr', SLUG], io())).toBe(0)
    const out = io({ FAKE_GH_VIEW: view(reviewer) })
    expect(await run(['release', SLUG], out)).toBe(0)
    const text = out.stdout.join('\n')
    expect(text).toContain(`## Not confirmed\n- ${PERSON} — for the person${reason}`)
    expect(text).toContain(`Warning: 1 criterion was not confirmed by the reviewer: ${PERSON}`)
    const json = io({ FAKE_GH_VIEW: view(reviewer) })
    expect(await run(['release', SLUG, '--json'], json)).toBe(0)
    expect(JSON.parse(json.stdout.join(''))).toMatchObject({
      confirmed: [],
      unconfirmed: [{ text: PERSON }],
    })
  })
})
