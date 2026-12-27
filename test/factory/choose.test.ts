// What can start now depends on the recorded runs, on the code host and on the policy (#545).
import { readFileSync, writeFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { expect, it } from 'vitest'
import { writeExecutable } from '../../measure/smoke/executable.js'
import { chooseItems } from '../../src/factory/choose.js'
import type { Queued } from '../../src/factory/order.js'
import type { Policy } from '../../src/policy/policy.js'
import { appendEvent, writeUserConfig } from '../../src/state/store.js'
import { isolatedClientEnv } from '../helpers/io.js'
import { tempDir, tempRepo } from '../helpers/temp.js'

const pull = (number: number) => `https://github.com/example/fixture/pull/${number}`
const item = (id: number | string, turn: Partial<Queued> = {}): Queued => ({
  ...{ id: String(id), title: `Task ${id}`, body: 'Type: fix', url: '' },
  ...turn,
})
const grant = (values: Partial<Policy> = {}) =>
  ({ until: 'draft', integration: null, kinds: ['fix'], authors: ['anyone'], ...values }) as Policy

function board(settings: Record<string, string> = {}) {
  const [root, store, bin] = [tempRepo(), tempDir(), tempDir()]
  const answers = join(bin, 'answers.json')
  const asked = join(bin, 'asked')
  writeFileSync(asked, '')
  writeExecutable(
    join(bin, 'gh'),
    `#!/usr/bin/env node
const { appendFileSync, readFileSync } = require('node:fs')
appendFileSync(${JSON.stringify(asked)}, process.argv[4] + '\\n')
const state = JSON.parse(readFileSync(${JSON.stringify(answers)}, 'utf8'))[process.argv[4].split('/').at(-1)]
if (!state) process.exit(1)
console.log(JSON.stringify({ state, mergedAt: null }))
`,
  )
  writeUserConfig(store, { 'queue-authors': 'anyone', ...settings })
  const env = {
    ...isolatedClientEnv(),
    WHOLELOOP_HOME: store,
    PATH: `${bin}${delimiter}${process.env.PATH}`,
  }
  const pulls: Record<string, string> = {}
  type Event = Parameters<typeof appendEvent>[3]
  const add = (id: string, event: Event) => appendEvent(store, id, root, event)
  return {
    add,
    /** A run that took an item, with a pull request in the state that the host gives. */
    run(id: number, state?: 'OPEN' | 'MERGED' | 'CLOSED' | '', more: object = {}) {
      const slug = `task-${id}`
      add(slug, {
        ...{ type: 'plan.started', slug, workType: 'fix' },
        tracker: { id: String(id), title: `Task ${id}`, body: '', url: '' },
        ...more,
      } as Event)
      if (state === undefined) return
      add(slug, { type: 'pr.opened', url: pull(id), number: id })
      pulls[id] = state
    },
    choose(queue: Queued[], policy: Policy | undefined = grant(), only = false) {
      writeFileSync(answers, JSON.stringify(pulls))
      const notes: string[] = []
      const { free, left, started, merges } = chooseItems({
        queue,
        grant: policy,
        reading: { root, store, env, said: new Map(), only },
        notes,
      })
      return {
        free: free.map(({ item: { id } }) => id),
        left: Object.fromEntries(left.map(({ id, reason }) => [id, reason])),
        whys: free.map(({ why }) => why),
        started: started.map(({ id }) => id),
        merges,
        notes,
        asked: readFileSync(asked, 'utf8').trim().split('\n').filter(Boolean),
      }
    },
  }
}

it('waits until each blocker is merged, and names what it waits for', () => {
  const { run, choose } = board()
  const queue = [
    item(1),
    item(2, { blockedBy: ['1'] }),
    item(3, { blockedBy: ['10', '11'] }),
    item(4, { blockedBy: ['12'] }),
    item(5, { blockedBy: ['13', '1'] }),
    item(6, { blockedBy: ['99'] }),
    item(7, { blockedBy: null }),
  ]
  run(10, 'MERGED')
  run(11, 'OPEN')
  run(12, 'MERGED')
  run(13, 'CLOSED')
  const chosen = choose(queue)
  expect(chosen).toMatchObject({
    free: ['1', '4'],
    whys: ['place 1 in the queue', 'place 4 in the queue, what it waited for is done: 12'],
    left: {
      2: 'waits for 1',
      3: 'waits for 11',
      5: 'waits for 13 (not in the queue) and 1',
      6: 'waits for 99 (not in the queue)',
      7: 'its blockedBy is not a list of ids, so what it waits for is unknown',
    },
    // Something can start, so no merge is asked for.
    merges: [],
  })
  // The host is asked once for each pull request.
  expect(chosen.asked.sort()).toEqual([10, 11, 12, 13].map(pull))
})

it('takes integrated work as finished only for a policy that ends on that branch', () => {
  const { add, run, choose } = board()
  run(1, 'MERGED', { integrationBase: 'review/queue' })
  add('task-1', {
    ...{ type: 'policy.integrated', branch: 'review/queue', commit: 'abc' },
    policy: { id: 'policy', point: 'integrate', heard: 'policy', evidence: 'Reviewed.' },
  })
  const queue = [item(2, { blockedBy: ['1'] })]
  const integrated = grant({ until: 'integrated', integration: 'review/queue' })
  expect(choose(queue, integrated).free).toEqual(['2'])
  for (const policy of [grant(), grant({ until: 'integrated', integration: 'review/other' })])
    expect(choose(queue, policy).left).toEqual({ 2: 'waits for 1 (only on review/queue)' })
})

it('names a circle and takes none of its items', () => {
  const { choose } = board()
  const queue = [
    item(1, { blockedBy: ['3'] }),
    item(2, { blockedBy: ['1'] }),
    item(3, { blockedBy: ['2'] }),
    item(4, { blockedBy: ['4'] }),
    item(5, { blockedBy: ['1'] }),
    item(6),
  ]
  expect(choose(queue)).toMatchObject({
    free: ['6'],
    left: {
      1: 'waits in a circle: 1, 3, 2, 1',
      2: 'waits in a circle: 2, 1, 3, 2',
      3: 'waits in a circle: 3, 2, 1, 3',
      4: 'waits for itself',
      5: 'waits for 1',
    },
  })
})

it('names first the pull request that frees the most work', () => {
  const { run, choose } = board()
  for (const id of [1, 2, 3]) run(id, 'OPEN')
  const queue = [
    ...[1, 2, 3].map((id) => item(id)),
    item(4, { blockedBy: ['1'] }),
    item(5, { blockedBy: ['2'] }),
    item(6, { blockedBy: ['5'] }),
    item(7, { blockedBy: ['6', '1'] }),
  ]
  expect(choose(queue)).toMatchObject({
    free: [],
    started: ['1', '2', '3'],
    merges: [
      { url: pull(2), frees: ['5', '6', '7'] },
      { url: pull(1), frees: ['4', '7'] },
    ],
  })
})

it('judges the kind of work by the text first, then by the field', () => {
  const { choose } = board()
  const queue = [
    item(1, { type: 'feat' }),
    item(2, { body: 'Trim them.', type: 'feat' }),
    item(3, { body: 'Trim them.', type: 'epic' }),
    item(4, { body: 'Trim them.' }),
  ]
  expect(choose(queue)).toMatchObject({
    free: ['1', '4'],
    left: {
      2: 'of kind feat, and the policy covers fix',
      3: 'of kind epic, which is not a kind of work, and the policy covers fix',
    },
  })
  expect(choose(queue, grant({ kinds: ['fix', 'feat'] })).left).toEqual({
    3: 'of kind epic, which is not a kind of work, and the policy covers fix and feat',
    4: 'names no kind of work, and the policy covers fix and feat',
  })
})

it('keeps the slices of a published plan in its order, and in order of their merges', () => {
  const { add, run, choose } = board({ 'queue-order': 'priority' })
  const slices = ['tidy-titles', 'empty-titles', 'long-titles'].map((slug) => ({
    ...{ slug, type: 'fix' as const, delivers: slug },
  }))
  add('titles', { type: 'plan.started', kind: 'initiative', slug: 'title-cleanup' })
  add('titles', { type: 'plan.approved', hash: 'checked', by: 'person', slices } as never)
  const slice = (id: number, slug: string, turn: Partial<Queued> = {}) =>
    item(id, { body: `Type: fix\nInitiative: title-cleanup\nSlice: ${slug}`, ...turn })
  const queue = [
    slice(3, 'long-titles', { priority: 'urgent' }),
    item(9, { priority: 'high' }),
    slice(2, 'empty-titles'),
    slice(1, 'tidy-titles', { priority: 'low' }),
  ]
  expect(choose(queue)).toMatchObject({
    free: ['1', '9'],
    left: { 2: 'waits for the slice tidy-titles', 3: 'waits for the slice empty-titles' },
  })
  // The host knows of the merge before anybody records the release.
  run(1, 'MERGED', { partOf: { run: 'titles', slug: 'title-cleanup' }, sliceSlug: 'tidy-titles' })
  expect(choose(queue)).toMatchObject({ free: ['2', '9'], started: [] })
})

it('skips a task without criteria only when it is told to', () => {
  const box = item(3, { body: 'Type: fix\n\n- [ ] Titles are trimmed' })
  const queue = [item(1), item(2, { body: 'Type: fix\n\n## Acceptance criteria\n' }), box]
  expect(board().choose(queue)).toMatchObject({ free: ['1', '2', '3'], left: {} })
  expect(board({ 'queue-incomplete': 'propose' }).choose(queue).free).toEqual(['1', '2', '3'])
  expect(board({ 'queue-incomplete': 'skip' }).choose(queue)).toMatchObject({
    free: ['3'],
    left: { 1: 'has no acceptance criteria', 2: 'has no acceptance criteria' },
  })
})

it('leaves what somebody has assigned, unless it is told to take it', () => {
  const queue = [item(1, { assignees: ['ada'] }), item(2, { assignees: [] }), item(3)]
  expect(board().choose(queue)).toMatchObject({ free: ['2', '3'], left: { 1: 'ada has it' } })
  expect(board({ 'queue-assigned': 'take' }).choose(queue).free).toEqual(['1', '2', '3'])
  const [both] = [item(4, { assignees: ['ada', 'grace'] })]
  expect(board().choose([both]).left).toEqual({ 4: 'ada and grace have it' })
})

it('names a priority that nobody ordered, and only reads when it is asked to', () => {
  const { add, run, choose } = board({ 'queue-order': 'priority', 'queue-priorities': 'now,later' })
  run(1, 'CLOSED')
  const queue = [item(1, { priority: 'blocker' }), item(2, { priority: 'LATER' }), item(3)]
  const looked = choose(queue, undefined, true)
  expect(looked).toMatchObject({ free: ['2', '1', '3'] })
  expect(looked.notes).toEqual([
    'Item 1: queue-priorities does not have its priority blocker, so it goes after the others.',
  ])
  add('task-3', { type: 'plan.started', slug: 'task-3', workType: 'fix' })
  expect(choose(queue).free).toEqual(['2', '1', '3'])
})
