// Recorded work in every phase and group, each piece as the events that lead there.

import type { NewEvent } from '../../src/state/events.js'
import { appendEvent, writeRunFile } from '../../src/state/store.js'
import { SPEC } from '../helpers/flow.js'
import { asked, committed, minute, opened, started, stop, taken } from '../log/log-fixture.js'

export const planned: NewEvent = {
  type: 'plan.started',
  slug: 'trim-names',
  idea: 'Trim the names of people',
}
export const approved: NewEvent = { type: 'plan.approved', hash: 'spec', by: 'person' }
const building: NewEvent = { type: 'build.started', branch: 'fix/names', base: 'a', limit: 3 }
export const check = (attempt: number, passed: boolean): NewEvent => ({
  type: 'check.recorded',
  attempt,
  passed,
  tree: 'b',
  checks: [{ name: 'test', passed }],
  criteria: [
    {
      text: "'a  b' becomes 'a b'",
      status: passed ? 'passed' : 'failed',
      evidence: `test "collapses spaces" ${passed ? 'passed' : 'failed'} in test`,
    },
  ],
})
export const merged = (mergedAt = '2026-12-01T10:00:00.000Z'): NewEvent => ({
  type: 'pr.merged',
  url: 'https://github.com/example/fixture/pull/7',
  number: 7,
  commit: 'ccddeeff00',
  mergedAt,
})
export const proposed: NewEvent[] = [
  planned,
  approved,
  building,
  check(1, true),
  committed[3],
  opened,
].filter((event) => event !== undefined)
const problem: NewEvent = { type: 'frame.started', slug: 'trim-names', problem: 'Names repeat' }
const question: NewEvent = {
  type: 'discover.started',
  slug: 'trim-names',
  question: 'Who writes the names?',
  budget: 1000,
}
const branch: NewEvent = {
  type: 'branch.started',
  slug: 'trim-names',
  branch: 'names',
  commit: 'aabbccddee',
  base: 'a',
  checks: [{ name: 'test', passed: true, seconds: 1 }],
}
const followed: NewEvent = {
  type: 'outcome.started',
  slug: 'trim-names',
  purpose: 'Names are easy to read',
  change: { commit: 'aabbccddee', at: '2026-12-01T10:00:00.000Z', title: 'Trim names' },
}

export const MEASURED = `${SPEC}
## Success
- [ ] Nobody reports a repeated name — checked by the person

## Measurement plan
| Metric | Kind | Baseline | Target | Source | Window | Closing rule |
| --- | --- | --- | --- | --- | --- | --- |
| names-corrected | adoption | not instrumented | at most 5 | support | a week | D+7 |

Checkpoints: D+7
`
export const WITH_SUCCESS = `${SPEC}
## Success
- [ ] Nobody reports a repeated name — checked by the person
`

const slices: NewEvent = {
  ...{ type: 'plan.approved', hash: 'prd', by: 'person' },
  slices: [
    { slug: 'trim-first', type: 'fix', delivers: 'Trim the first name' },
    { slug: 'trim-last', type: 'fix', delivers: 'Trim the last name' },
  ],
} as NewEvent

type Place = 'd' | 'c' | 's' | 'n' | 'y' | 'u'
export const STATES = {
  d: 'done',
  c: 'current',
  s: 'stopped',
  n: 'not needed',
  y: 'not yet',
  u: 'not seen',
} as const

export interface Recorded {
  name: string
  events: NewEvent[]
  document?: string
  group: 'waiting' | 'stopped' | 'working' | 'review' | 'other'
  /** The state of each phase, in order. */
  phases: string
}
const row = (
  name: string,
  group: Recorded['group'],
  phases: `${Place}${Place}${Place}${Place}${Place}` | string,
  events: NewEvent[],
  document?: string,
): Recorded => ({ name, group, phases, events, ...(document ? { document } : {}) })

export const RECORDED: Recorded[] = [
  row('a question', 'other', 'cyyyy', [question]),
  row('an answered question', 'other', 'dyyyy', [
    question,
    { type: 'discover.finished', spent: 10, budget: 1000, found: { findings: 4, unknowns: 1 } },
  ]),
  row('a question that ended with its answer', 'other', 'dnnnn', [
    question,
    { type: 'discover.finished', spent: 10, budget: 1000 },
    { type: 'run.done' },
  ]),
  row('a problem', 'other', 'cyyyy', [problem]),
  row('a problem on hold', 'other', 'cyyyy', [
    problem,
    { type: 'frame.decided', decision: 'hold', note: 'Later' },
  ]),
  row('a problem decided go', 'other', 'dcyyy', [
    problem,
    { type: 'frame.decided', decision: 'go', note: 'It is real' },
  ]),
  row('a plan', 'other', 'ncyyy', [planned]),
  row('an approved spec', 'other', 'ndcyy', [planned, approved]),
  row('a build', 'other', 'ndcyy', [planned, approved, building, check(1, false)]),
  row('a build out of attempts', 'stopped', 'ndsyy', [
    ...[planned, approved, building, check(1, false), check(2, false), check(3, false)],
  ]),
  row('a commit', 'other', 'ndcyy', proposed.slice(0, 5)),
  row('a pull request', 'review', 'ndcyy', proposed),
  row('a merge that nothing measures', 'other', 'nddnn'.replace('nn', 'dn'), [
    ...proposed,
    merged(),
  ]),
  row(
    'a merge that waits for a decision',
    'waiting',
    'ndddc',
    [...proposed, merged()],
    WITH_SUCCESS,
  ),
  row('a checkpoint that is due', 'waiting', 'ndddc', [...proposed, merged()], MEASURED),
  row(
    'a checkpoint for later',
    'other',
    'ndddc',
    [...proposed, merged('2099-01-01T10:00:00.000Z')],
    MEASURED,
  ),
  row(
    'a kept change',
    'other',
    'ndddd',
    [...proposed, merged(), { type: 'learn.recorded', decision: 'keep', success: [] }],
    WITH_SUCCESS,
  ),
  row('dropped work', 'other', 'ndsnn', [
    ...[planned, approved, building],
    { type: 'run.dropped', reason: 'Nobody needs it' },
  ]),
  row('a closed pull request', 'other', 'ndsnn', [
    ...proposed,
    { type: 'pr.closed', url: 'https://github.com/example/fixture/pull/7', number: 7 },
  ]),
  row('an initiative', 'other', 'ndcyy', [{ ...planned, kind: 'initiative' } as NewEvent, slices]),
  row('a question of an unattended run', 'waiting', 'ncyyy', [
    taken('trim-names'),
    ...asked('trim-names'),
  ]),
  row('an unattended run that was refused', 'stopped', 'nsyyy', [
    taken('trim-names'),
    started,
    stop('refused', 'The client refused git push.', 'Look at it.'),
  ]),
  row('a run whose controller is gone', 'stopped', 'nsyyy', [taken('trim-names'), started]),
  row('a branch of somebody else', 'other', 'uucyy', [branch]),
  row('a release of somebody else', 'other', 'uuudn', [followed]),
]

/** Records a case under an id, and says which document its approval kept. */
export function record(
  { store, repo }: { store: string; repo: string },
  { events, document }: Pick<Recorded, 'events' | 'document'>,
  slug = 'trim-names',
  at = 0,
) {
  events.forEach((event, index) => {
    const named = 'slug' in event ? { ...event, slug } : event
    appendEvent(store, `${slug}-a1b2c3`, repo, named as NewEvent, minute(at + index))
  })
  const kind = events.some((event) => 'kind' in event && event.kind === 'initiative')
  writeRunFile(store, `${slug}-a1b2c3`, kind ? 'initiative.md' : 'spec.md', document ?? SPEC)
}
