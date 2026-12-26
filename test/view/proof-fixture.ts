// One invented change in a real repository, with something for every part of its proof (#685).
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { run as cli } from '../../src/cli/run.js'
import type { NewEvent } from '../../src/state/events.js'
import { appendEvent, writeRunFile } from '../../src/state/store.js'
import { isolatedClientEnv, memoryIo } from '../helpers/io.js'
import { run as sh, tempDir, tempRepo } from '../helpers/temp.js'
import { minute, started, turn } from '../log/log-fixture.js'

export const SLUG = 'unique-products'
export const RUN = `${SLUG}-a1b2c3`
export const CRITERIA = {
  proven: 'A product that is there twice is counted once',
  before: 'The total of an empty order is 0',
  apart: 'The report has one line for each product',
  person: 'The list can be read on a phone',
  open: 'The words of the empty list are clear',
  failed: 'The total has two decimals',
  unproven: 'Old orders keep their total',
}
export const SPEC = `---
slug: ${SLUG}
---
# Count each product once

## Goal
An order can have the same product twice, and the report counts it twice.

It should count \`product\` once:
- in the list
- in the total

## Acceptance criteria
- [ ] ${CRITERIA.proven} — checked by test "counts a repeated product once"
- [ ] ${CRITERIA.before} — checked by test "an empty order is 0"
- [ ] ${CRITERIA.apart} — checked by command "node report.js"
- [ ] ${CRITERIA.person} — checked by the person, at 375px width
- [ ] ${CRITERIA.open} — checked by the person
- [ ] ${CRITERIA.failed} — checked by command "node total.js"
- [ ] ${CRITERIA.unproven} — checked by test "old orders"

## Context
- Decided without the person: Which name wins? The first one, because the list is in that order.
`
export const grant = (point: 'spec' | 'result' | 'ready', evidence: string) => ({
  ...{ id: 'policy-one', point, heard: 'policy' as const, evidence },
})

const test = (name: string, status: 'sensitive' | 'kept' | 'not tried', reason?: string) => ({
  ...{ test: name, status, ...(reason ? { reason } : {}) },
  ...(status === 'sensitive' ? { base: 'failed' as const } : {}),
})

export const results = (person: string) => [
  {
    ...{ text: CRITERIA.proven, status: 'passed' as const },
    evidence:
      'test "counts a repeated product once" passed in test; test "counts a repeated product once" fails without the change, passes with it',
    sensitivity: [test('counts a repeated product once', 'sensitive')],
  },
  {
    ...{ text: CRITERIA.before, status: 'passed' as const },
    evidence:
      'test "an empty order is 0" passed in test; test "an empty order is 0" passes with and without the change',
    sensitivity: [test('an empty order is 0', 'kept')],
  },
  {
    ...{ text: CRITERIA.apart, status: 'passed' as const },
    evidence: 'command "node report.js" exited 0 in 0.1s',
  },
  { text: CRITERIA.person, status: 'person' as const, evidence: person },
  { text: CRITERIA.open, status: 'person' as const, evidence: 'for the person' },
  {
    ...{ text: CRITERIA.failed, status: 'failed' as const },
    evidence: 'command "node total.js" exited 1:\nPRINTED BY THE COMMAND',
  },
  {
    ...{ text: CRITERIA.unproven, status: 'unverified' as const },
    evidence:
      'the checks do not list passing tests by name, so test "old orders" cannot be confirmed',
  },
]

export interface Change {
  repo: string
  store: string
  base: string
  commit: string
  tree: string
}

/** A repository with the commit of the change, and an empty store. */
/** `files` are there before the change, for a case that runs something in the repository. */
export function changed(files: Record<string, string> = {}): Change {
  const repo = tempRepo({
    ...files,
    'products.js': 'module.exports = (list) => list\n',
    'README.md': '# Orders\n',
  })
  const git = (...args: string[]) => sh(repo, 'git', args)
  const base = git('rev-parse', 'HEAD')
  git('checkout', '--quiet', '-b', `fix/${SLUG}`)
  writeFileSync(join(repo, 'products.js'), 'module.exports = (list) => [...new Set(list)]\n')
  writeFileSync(join(repo, 'products.test.js'), '// a repeated product\n')
  git('add', '-A')
  git('commit', '--quiet', '-m', 'fix: count each product once')
  const [commit, tree] = [git('rev-parse', 'HEAD'), git('rev-parse', 'HEAD^{tree}')]
  git('checkout', '--quiet', 'main')
  return { repo, store: tempDir(), base, commit, tree }
}

const ROUND = {
  ...{ review: 'read-one', round: 1, passed: true },
  scores: [
    ...(['correctness', 'tests'] as const).map((angle, index) => ({
      ...{ angle, score: 9 - index, minimum: 8, client: 'opencode', model: 'fixture/reader' },
    })),
  ],
}

/** Everything that a finished change records, with what a person decided or a policy did. */
export const finished = (
  { base, commit, tree }: Change,
  by: 'person' | 'policy' = 'person',
  extra: Partial<Extract<NewEvent, { type: 'check.recorded' }>> = {},
): NewEvent[] => {
  const policy = by === 'policy'
  return [
    { type: 'plan.started', slug: SLUG, workType: 'fix', idea: 'Count each product once' },
    {
      ...{ type: 'plan.approved', hash: 'spec' },
      ...(policy
        ? { policy: grant('spec', 'Checked spec for tracker item 7.') }
        : { by: 'person' as const }),
    },
    {
      ...{ type: 'build.started', branch: `fix/${SLUG}`, base, limit: 3 },
      approvals: 'spec-and-result',
      gate: {
        ...{ minimum: 8, from: 'repository' as const, rounds: 3 },
        angles: ROUND.scores.map(({ angle }) => ({ angle, minimum: 8 })),
      },
    },
    started,
    turn('build'),
    {
      ...{ type: 'check.recorded', attempt: 1, passed: true, tree },
      checks: [{ name: 'test', passed: true }],
      criteria: results('for the person, at 375px width'),
      ...extra,
    },
    {
      type: 'criterion.confirmed',
      confirmation: {
        criterion: `${CRITERIA.person} — checked by the person, at 375px width`,
        ...{ note: 'It fits', met: true, evidence: 'checked by the person', heard: 'yes', tree },
      },
    },
    { type: 'build.reviewed', result: { ...ROUND, tree, base, findings: [], aside: [] } },
    {
      ...{ type: 'build.committed', commit, tree },
      ...(policy
        ? {
            policy: grant(
              'result',
              'Review by angles: 9, 8, minimum 8. No person read the change.',
            ),
          }
        : { heard: 'yes' as const }),
    },
    { type: 'pr.opened', number: 7, url: 'https://code.example.test/orders/pull/7' },
    ...(policy
      ? [
          {
            ...{ type: 'pr.ready' as const, number: 7 },
            url: 'https://code.example.test/orders/pull/7',
            policy: grant('ready', 'No person read the change.'),
          },
        ]
      : []),
  ]
}

export function recordChange(
  { store, repo }: Change,
  events: readonly NewEvent[],
  spec: string | null = SPEC,
  run = RUN,
): void {
  events.forEach((event, index) => void appendEvent(store, run, repo, event, minute(index)))
  if (spec !== null) writeRunFile(store, run, 'spec.md', spec)
}

/** wl as a person runs it in the folder of the project. */
export function terminal({ repo, store }: Change, cwd = repo) {
  return async (args: string[], env: NodeJS.ProcessEnv = {}, line?: (text: string) => string) => {
    const io = memoryIo(cwd, { ...isolatedClientEnv(), WHOLELOOP_HOME: store, ...env })
    if (line) io.line = async (question) => line(question)
    const code = await cli(args, io)
    return { code, out: io.stdout.join('\n'), err: io.stderr.join('\n') }
  }
}
