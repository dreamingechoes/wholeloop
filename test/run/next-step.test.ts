// Every step that a run can take next, decided from facts: no repository, no client and no file.
import { describe, expect, it } from 'vitest'
import type { Policy } from '../../src/policy/policy.js'
import { type Facts, nextStep } from '../../src/run/next-step.js'
import type { RunEvent } from '../../src/state/events.js'
import type { RunState } from '../../src/state/run-state.js'

const CHECKED = { attempt: 1, passed: true, tree: 'tree', after: 'tree', checks: [], criteria: [] }
const PR = { url: 'https://github.com/example/fixture/pull/7', head: 'c1', base: 'main' }

const planning = { phase: 'planning', specHash: null }
const building = { phase: 'building', specHash: 'spec', branch: 'fix/trim', commit: null }
const committed = {
  ...{ phase: 'committed', specHash: 'spec', branch: 'fix/trim' },
  ...{ commit: 'c1', committedTree: 'tree', lastCheck: CHECKED },
}
const published = { ...committed, phase: 'in review', pr: PR }

type Given = Omit<Partial<Facts>, 'run' | 'grant'> & {
  run?: Record<string, unknown>
  grant?: Record<string, unknown>
}

/** A fact that a case does not give must not be read by it, so asking for one fails the case. */
function factsFor({ run, grant, ...facts }: Given): Facts {
  const known: Partial<Facts> = {
    run: {
      ...{ id: 'trim-titles-fixture', slug: 'trim-titles', approvals: 'spec', attempts: 0 },
      ...{ history: [], limit: 3, policyDecisions: [], ...run },
    } as unknown as RunState,
    grant: {
      ...{ until: 'draft', points: ['spec', 'result'], attempts: 3, ...grant },
    } as unknown as Policy,
    ...{ events: [], reply: false, person: false, reviewing: false, now: 0 },
    ...{ standing: null, held: null, reservedStands: true, reservedRounds: 2, unproved: null },
    withheld: { spec: false, result: false },
    ...facts,
  }
  return new Proxy(known as Facts, {
    get(target, name) {
      if (!(name in target)) throw new Error(`This case does not say ${String(name)}.`)
      return target[name as keyof Facts]
    },
  })
}

const said = (given: Given) => {
  const next = nextStep(factsFor(given))
  return typeof next === 'string' ? next : `${next.reason}: ${next.message}`
}

const planChecked = [
  { type: 'plan.checked', approvalHash: 'hash', at: '2026-12-01T10:00:00.000Z' },
] as unknown as RunEvent[]
const proposal = { criteria: ['It trims a tab.'], questions: [], assumed: [], problem: null }
const withSpec = { points: ['spec', 'result'] }
const tried = (times: number) => Array.from({ length: times }, () => ({}))

describe('the plan', () => {
  it.each<[string, Given, string | RegExp]>([
    ['is written first', { run: planning }, 'plan'],
    [
      'goes to a person when the policy does not approve it',
      { run: planning, events: planChecked, grant: { points: [] } },
      /^person: .*spec/i,
    ],
    [
      'goes to a person when the settings keep it for one',
      {
        run: { ...planning, tracker: { id: '4' } },
        ...{ events: planChecked, grant: withSpec, withheld: { spec: true, result: false } },
      },
      /^person: /,
    ],
    [
      'goes on after its check when the policy approves it',
      { run: { ...planning, tracker: { id: '4' } }, events: planChecked, grant: withSpec },
      'plan',
    ],
    [
      'takes the answer of a person',
      { run: planning, events: planChecked, grant: { points: [] }, reply: true },
      'plan',
    ],
    ['is reviewed when it has a minimum', { run: planning, standing: 'review' }, 'review'],
    ['is corrected after its review', { run: planning, standing: 'correct' }, 'plan'],
    [
      'stops with criteria that wl may not accept',
      {
        run: { ...planning, criteria: { from: 'proposed' } },
        proposed: { ...proposal, problem: 'It names no test.' } as unknown as Facts['proposed'],
      },
      /^person: /,
    ],
  ])('%s', (_name, given, expected) => {
    if (typeof expected === 'string') expect(said(given)).toBe(expected)
    else expect(said(given)).toMatch(expected)
  })
})

describe('the build', () => {
  const passed = { ...building, lastCheck: CHECKED }
  const both = { ...passed, approvals: 'spec-and-result' }
  const angles = { evidence: 'All of them passed.', angles: [9] }

  it.each<[string, Given, string | RegExp]>([
    ['starts once the spec is approved', { run: building }, 'build'],
    [
      'does not start under a policy that ends with the plan',
      { run: building, grant: { until: 'planned' } },
      'endpoint: Reached planned.',
    ],
    [
      'waits for a person when its reserved checks changed',
      { run: building, reservedStands: false },
      /^person: The reserved checks of trim-titles/,
    ],
    [
      'stops when it comes back for the same reserved check',
      {
        run: {
          ...building,
          reserved: { hash: 'r', told: [{ rule: 'No tab is kept.', since: 2 }] },
          lastCheck: { ...CHECKED, passed: false, reserved: { failed: ['No tab is kept.'] } },
        },
      },
      /^person: The change came back 2 times/,
    ],
    [
      'stops without attempts left',
      {
        run: { ...building, history: tried(3), lastCheck: { ...CHECKED, passed: false } },
      },
      'limit: The build reached its 3 attempts.',
    ],
    [
      'goes on after a failed check',
      { run: { ...building, history: tried(1), lastCheck: { ...CHECKED, passed: false } } },
      'build',
    ],
    ['is reviewed before its commit', { run: passed, held: 'review' }, 'review'],
    ['is corrected after that review', { run: passed, held: 'correct' }, 'build'],
    [
      'stops when no attempt is left for the correction',
      { run: { ...passed, history: tried(3) }, held: 'correct' },
      /^limit: The build used its 3 attempts, and its review/,
    ],
    [
      'shows the result to a person when the policy does not accept it',
      { run: both, checked: true, grant: { points: ['spec'] }, angles },
      /^person: /,
    ],
    [
      'shows the result when the settings keep it for a person',
      { run: passed, checked: true, withheld: { spec: false, result: true }, angles },
      /^person: /,
    ],
    [
      'is committed when the review of several angles lets it through',
      { run: both, checked: true, held: 'passed', angles, criteria: [] },
      'build',
    ],
    [
      'waits for what the reserved checks do not prove',
      { run: both, checked: true, held: 'passed', angles, unproved: 'They did not run.' },
      /^person: .* They did not run\.$/,
    ],
    [
      'asks for the criteria that only a person can see',
      {
        run: both,
        ...{ checked: true, held: 'passed', angles },
        criteria: [
          {
            line: 'The page reads well — checked by person',
            text: 'The page reads well',
            ...{ met: undefined, note: undefined },
          },
        ],
      },
      /^person: Look at this, and say if it is met: The page reads well/,
    ],
    ['goes on with files that changed after their check', { run: both, checked: false }, 'build'],
    ['takes the answer of a person', { run: both, checked: true, reply: true }, 'build'],
  ])('%s', (_name, given, expected) => {
    if (typeof expected === 'string') expect(said(given)).toBe(expected)
    else expect(said(given)).toMatch(expected)
  })
})

describe('after the commit', () => {
  const ready = { until: 'ready', points: ['spec', 'result', 'ready'] }
  const review = { tree: 'tree', findings: [] }

  it.each<[string, Given, string | RegExp]>([
    ['the pull request is opened', { run: committed }, 'pull request'],
    [
      'another model reads it first when somebody asked for it',
      { run: committed, reviewing: true },
      'review',
    ],
    ['a draft is where the policy ends', { run: published }, 'endpoint: Reached draft.'],
    [
      'the findings of a person open the build again',
      { run: { ...published, review: { ...review, findings: ['A tab stays.'] } } },
      'build',
    ],
    [
      'a clear review marks it ready',
      { run: { ...published, review }, grant: ready, checked: true, criteria: [] },
      'pull request',
    ],
    [
      'a person reads it when nobody reviewed it',
      { run: published, grant: ready, committedAngles: { problem: 'No review.' } },
      /^person: Review the committed tree tree\./,
    ],
    [
      'a commit that the pull request does not have is sent',
      { run: { ...published, commit: 'c2' }, grant: ready },
      'pull request',
    ],
    [
      'an attempt of a goal that brought no gain ends',
      {
        run: { phase: 'dropped', goalOf: { run: 'g', slug: 'light-page' }, dropReason: 'No gain.' },
      },
      'limit: trim-titles ended: No gain.',
    ],
  ])('%s', (_name, given, expected) => {
    if (typeof expected === 'string') expect(said(given)).toBe(expected)
    else expect(said(given)).toMatch(expected)
  })
})
