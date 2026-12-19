import { describe, expect, it } from 'vitest'
import { parseSpec } from '../../src/plan/spec.js'
import {
  forReviewer,
  type PullRequest,
  pullRequestBody,
  withoutTaskBoxes,
} from '../../src/pr/body.js'
import { fillTemplate } from '../../src/pr/template.js'
import type { RunState } from '../../src/state/project.js'

const specText = `---
slug: collapse-spaces
type: fix
status: approved
---
# Collapse spaces in titles

## Goal
Titles never contain repeated spaces.

## Acceptance criteria
- [ ] 'a  b' becomes 'a b' — checked by test "collapses spaces"
- [ ] The title reads well on the dashboard — checked by the person

## Checks
npm test
`

const run: RunState = {
  id: 'collapse-spaces-abc123',
  repo: '/repo',
  slug: 'collapse-spaces',
  workType: 'fix',
  issue: null,
  after: null,
  lesson: null,
  kind: 'change',
  slices: null,
  partOf: null,
  phase: 'committed',
  specHash: 'hash',
  branch: 'fix/collapse-spaces',
  base: 'base',
  worktree: null,
  lastSession: null,
  setupCommits: [],
  attempts: 1,
  limit: 3,
  approvals: null,
  verify: null,
  lastCheck: {
    attempt: 1,
    passed: true,
    tree: 'tree',
    checks: [{ name: 'test', passed: true }],
    criteria: null,
  },
  history: [{ attempt: 1, passed: true, failing: [], followUp: 0 }],
  baseline: {
    at: '2026-12-01T10:00:00.000Z',
    commit: 'base',
    tree: 'base-tree',
    passed: true,
    checks: [{ name: 'test', command: 'npm test', passed: true }],
  },
  commit: 'commit',
  notes: [],
  buildStartedAt: null,
  buildCommits: ['commit'],
  followUp: 0,
  updates: 0,
  merging: null,
  committedTree: 'tree',
  why: 'Repeated spaces made titles hard to scan, so they collapse to one.',
  pr: null,
  merge: null,
  learned: null,
  updatedAt: '2026-12-01T10:05:00.000Z',
}

const request = (changes: Partial<PullRequest> = {}, state: Partial<RunState> = {}) =>
  pullRequestBody({
    spec: parseSpec(specText),
    specText,
    run: { ...run, ...state },
    files: [
      { path: 'titles.js', status: 'M', insertions: 1, deletions: 1 },
      { path: 'titles.test.js', status: 'A', insertions: 6, deletions: 0 },
      { path: 'logo.png', status: 'A', insertions: null, deletions: null },
    ],
    others: [],
    ...changes,
  })

const approvals = '**Approvals:** The person approved the spec, and the result before the commit.'

const details = `${approvals}

<details><summary>Full spec</summary>

${specText.trim().replaceAll('- [ ] ', '- ')}

</details>
`

describe('the pull request body', () => {
  it('shows a why wrapped like a commit body as prose (#127)', () => {
    const body = request(
      {},
      { why: 'Repeated spaces made titles\nhard to scan.\n\nRejected: a setting.' },
    )
    expect(body.split('\n').slice(0, 3)).toEqual([
      'Repeated spaces made titles hard to scan.',
      '',
      'Rejected: a setting.',
    ])
  })

  it('passing on the first attempt', () => {
    expect(request()).toBe(`Repeated spaces made titles hard to scan, so they collapse to one.

## Changes
- \`titles.js\`: modified, +1 -1
- \`titles.test.js\`: added, +6
- \`logo.png\`: added, binary

## Acceptance criteria
### For the reviewer
- [ ] The title reads well on the dashboard — checked by the person

### Covered by the checks
- 'a  b' becomes 'a b' — checked by test "collapses spaces"

## Checks
| Check | Result |
| --- | --- |
| test | passed |

Passed on attempt 1 of 3. The base passed the same checks before the change.

${details}`)
  })

  it('places each recorded block in one template section, including the editable criteria', () => {
    const body = `Fix the title.

## Changes
- titles.js: modified

## Acceptance criteria
### Verified by wl
- [x] Spaces collapse — test passed
### For the reviewer
- [ ] Title fits — for the person

## Checks
| Check | Result |
| test | passed |

## Success
- Titles read well

### Before the change
    Failed: title wraps

${approvals}

**Verify:** criteria: recorded checks.

<details><summary>Full spec</summary>

# Spec
- Spaces collapse

</details>

Closes #31
`
    const template = '## Why\n\n## Changes\n\n## Verification\n'
    expect(fillTemplate(template, body, 'Fix the title.')).toBe(`## Why

Fix the title.

## Changes

- titles.js: modified

## Verification

| Check | Result |
| test | passed |

### Verified by wl
- [x] Spaces collapse — test passed
### For the reviewer
- [ ] Title fits — for the person

## wholeloop

### Success
- Titles read well

#### Before the change
    Failed: title wraps

${approvals}

**Verify:** criteria: recorded checks.

<details><summary>Full spec</summary>

# Spec
- Spaces collapse

</details>

Closes #31
`)
    const dedicated = fillTemplate(
      `${template}\n## Acceptance criteria\n\n## Success checks\n\n## Approvals\n\n## Verify level\n\n## Full specification\n`,
      body,
    )
    expect(dedicated.split('## wholeloop\n\n')[1]).toBe('Closes #31\n')
    expect(dedicated).toContain('## Acceptance criteria\n\n### Verified by wl')
    expect(dedicated).toContain('## Success checks\n\n- Titles read well\n\n### Before the change')
    expect(dedicated).toContain(`## Approvals\n\n${approvals}`)
    expect(dedicated).toContain('## Verify level\n\n**Verify:** criteria: recorded checks.')
    expect(dedicated).toContain('## Full specification\n\n<details><summary>Full spec</summary>')
    expect(dedicated.match(/- \[x\] Spaces collapse/g)).toHaveLength(1)
    expect(dedicated.match(/\| test \| passed \|/g)).toHaveLength(1)
  })

  it('after a failed attempt, with an issue and another commit on the branch', () => {
    const body = request(
      {
        others: [
          { sha: '2bbf359a02401c927188990add2e017d55ef8a03', subject: 'fix: set the status' },
        ],
      },
      {
        issue: 42,
        attempts: 2,
        history: [
          { attempt: 1, passed: false, failing: ['test'], followUp: 0 },
          { attempt: 2, passed: true, failing: [], followUp: 0 },
        ],
      },
    )
    expect(body).toMatch(/^Repeated spaces .+\n\nCloses #42\n\n## Changes\n/)
    expect(body).toContain('Passed on attempt 2 of 3. Attempt 1 failed: test. The base passed')
    expect(body).toContain(
      `## Also on this branch\nThese commits are not part of the approved spec:\n- 2bbf359 fix: set the status\n\n${approvals}\n\n<details>`,
    )
  })

  it('points out what goes beyond the spec, and names the commit that declared the checks', () => {
    const body = request({
      attention: [
        { path: 'package-lock.json', reason: 'a lockfile changed' },
        { path: 'src/other.js', reason: 'not mentioned in the spec' },
      ],
      setup: [
        { sha: '93d1093abc', subject: 'chore(wholeloop): declare the checks for this project' },
      ],
    })
    expect(body).toContain(
      [
        '### Worth a look',
        'These parts of the change go beyond what the spec describes:',
        '- `package-lock.json`: a lockfile changed',
        '- `src/other.js`: not mentioned in the spec',
        '',
        '## Checks',
      ].join('\n'),
    )
    expect(body).toContain(
      `## Set up by wl\n- 93d1093 chore(wholeloop): declare the checks for this project: declares the checks wl ran, committed apart so it never mixes with the change.\n\n${approvals}\n\n<details>`,
    )
  })

  it('says when another pull request carries the same settings commit (#259)', () => {
    const body = request({
      setup: [
        { sha: '93d1093abc', subject: 'chore(wholeloop): declare the checks for this project' },
      ],
      shared: [{ slug: 'first-slice', branch: 'feat/first-slice' }],
    })
    expect(body).toContain(
      '- The same settings are committed on `feat/first-slice`: whichever pull request merges second no longer shows them.',
    )
  })

  it('repeats the differences from the issue right after the link to it', () => {
    const withDifferences = specText.replace(
      '## Checks',
      '## Differences from the issue\n- The issue asks for "N minutes"; the person chose "N min read".\n\n## Checks',
    )
    const body = request(
      { spec: parseSpec(withDifferences), specText: withDifferences },
      { issue: 2 },
    )
    expect(body).toContain(
      'Closes #2\n\n## Differences from the issue\n- The issue asks for "N minutes"; the person chose "N min read".\n\n## Changes',
    )
  })

  it('without a why, with every criterion for the person and no recorded base', () => {
    const personal = specText.replace('checked by test "collapses spaces"', 'checked by review')
    const body = pullRequestBody({
      spec: parseSpec(personal),
      specText: personal,
      run: { ...run, why: null, baseline: null },
      files: [],
      others: [],
    })
    expect(body).toMatch(/^Titles never contain repeated spaces\.\n\n## Acceptance/)
    expect(body).toContain('### For the reviewer\n- [ ] ')
    expect(body).not.toContain('### Covered by the checks')
    expect(body).toContain('Passed on attempt 1 of 3.\n')
  })
})

describe('criteria checked by the person', () => {
  it.each([
    ['works — checked by the person', true],
    ['reads well — checked by the reviewer', true],
    ['looks right — checked by review', true],
    ['is fast — checked by test "fast" and the person', true],
    ['passes — checked by test "collapses spaces"', false],
    ['is ignored — checked by command "git check-ignore data"', false],
    ['is ignored — checked by git check-ignore data', true],
  ])('%j', (criterion, expected) => {
    expect(forReviewer(criterion)).toBe(expected)
  })
})

describe('the spec copy', () => {
  it('keeps task boxes only for the reviewer, leaving code examples as written', () => {
    const text = [
      '- [ ] One — checked by the person',
      '  - [x] Two',
      '```',
      '- [ ] Example',
      '```',
    ].join('\n')
    expect(withoutTaskBoxes(text)).toBe(
      ['- One — checked by the person', '  - Two', '```', '- [ ] Example', '```'].join('\n'),
    )
  })
})
