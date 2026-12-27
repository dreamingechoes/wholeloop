// What the trial of a policy covers (#688): every point of a grant goes on once and stops once.
import { expect, it } from 'vitest'
import { LATER_POINTS, POLICY_POINTS } from '../../src/contracts/policy.js'
import { SITUATIONS, situationsOf } from '../../src/rehearse/situations.js'
import { stepsUpTo } from '../../src/rehearse/text.js'
import { everything, NO_LATER } from './play.js'

const sorted = (names: Iterable<string>) => [...new Set(names)].sort()

it('has a situation where each point goes on and one where it stops', () => {
  const points = sorted([...POLICY_POINTS, ...LATER_POINTS])
  expect(sorted(SITUATIONS.flatMap(({ goes }) => goes))).toEqual(points)
  expect(sorted(SITUATIONS.flatMap(({ stops }) => stops))).toEqual(points)
  expect(sorted(SITUATIONS.map(({ id }) => id))).toHaveLength(SITUATIONS.length)
})

it.each([
  ['everything until the merge and after it', everything(), SITUATIONS.map(({ id }) => id)],
  [
    'a repository that looks once after a merge',
    { ...everything(), looksOnce: true },
    SITUATIONS.map(({ id }) => id).filter((id) => id !== 'late-failure'),
  ],
  [
    'a grant that ends at a draft',
    everything({ ...NO_LATER, until: 'draft', points: ['spec', 'result'] }),
    ['whole', 'less-than-asked', 'closed', 'revoked', 'stranger', 'draft-unanswered'],
  ],
  [
    'a queue that nobody can ask for one task',
    everything({ ...NO_LATER, until: 'draft', points: ['spec', 'result'], task: undefined }),
    ['whole', 'less-than-asked', 'revoked', 'stranger', 'draft-unanswered'],
  ],
  [
    'only the plan',
    everything({ ...NO_LATER, until: 'planned', points: ['spec'], review: undefined }),
    ['whole', 'less-than-asked', 'stranger'],
  ],
  [
    'what comes after a merge of the person',
    everything({
      until: 'draft',
      points: [],
      review: undefined,
      merge: undefined,
      learn: undefined,
    }),
    ['deployed', 'deployment-failed', 'steps', 'lowered', 'number-unread'],
  ],
])('tries only what the grant has: %s', (_name, grant, ids) => {
  expect(situationsOf(grant).map(({ id }) => id)).toEqual(ids)
})

it.each([
  [100, [50, 100]],
  [50, [25, 50, 100]],
  [1, [1, 100]],
])('plans steps up to a limit of %i%% and one beyond it', (limit, steps) => {
  expect(stepsUpTo(limit)).toEqual(steps)
})
