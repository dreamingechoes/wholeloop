// The spec and the recorded run that the tests of a pull request description start from.
import type { RunState } from '../../src/state/run-state.js'

export const specText = `---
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

export const run: RunState = {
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
