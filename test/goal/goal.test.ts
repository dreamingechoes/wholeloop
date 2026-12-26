// A goal from its first line to its end, through the commands (#604). Only a reading of wl moves it.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { listRuns } from '../../src/state/runs.js'
import { refusedElsewhere } from '../helpers/elsewhere.js'
import { run } from '../helpers/temp.js'
import { agreedGoal, GOAL, goalProject, writtenGoal } from './fixture.js'
import type { GoalParts } from './goal-text.js'

const check = ['goal', 'check', GOAL]

describe('wl goal start', () => {
  it('says where to write the goal and what comes next', async () => {
    const { invoke, repo, store } = goalProject()
    const { code, out } = await invoke('goal', 'start', GOAL, 'A light page')
    expect(code).toBe(0)
    expect(out).toContain(`work/${GOAL}/goal.md`)
    expect(out).toContain('Sections: Goal, Measure, Guardrails, Limits')
    expect(out).toContain(
      `Next: write its measure and limits with the person, then run wl goal check ${GOAL}`,
    )
    // It is no change, and it is no damaged record either.
    const unreadable: { run: string; problem: string }[] = []
    expect(listRuns(store, { repo, unreadable })).toEqual([])
    expect(unreadable).toEqual([])
  })

  it.each([
    [['Lighter Home', 'A light page'], 2],
    [['check', 'A light page'], 2],
    [[GOAL], 2],
  ])('refuses %j', async (args, code) => {
    expect((await goalProject().invoke('goal', 'start', ...args)).code).toBe(code)
  })

  it('refuses a name that is taken, and one that is not known', async () => {
    const { invoke } = await writtenGoal()
    expect((await invoke('goal', 'start', GOAL, 'Again')).code).toBe(3)
    const { code, err } = await invoke('goal', 'check', 'lighter-hom')
    expect(code).toBe(3)
    expect(err).toContain(GOAL)
  })
})

describe('wl goal check', () => {
  it('measures the commit and never the files of the checkout', async () => {
    const { invoke, repo, events } = await writtenGoal()
    writeFileSync(join(repo, 'page-weight'), '1 KB\n')
    const { code, out } = await invoke(...check)
    expect(code).toBe(0)
    expect(out.split('\n')).toEqual([
      'page-weight: 412 KB now, read 3 times between 412 and 412. The goal is at most 200.',
      'page-errors: 0 now, and it has to stay at most 0.',
      'A gain of less than 5 does not count. At most 5 attempts, until 2099-12-31.',
      'An attempt can change page-errors and page-weight, which the commands read. Name in goal-files what it should not.',
      `Next: show it to the person. When they agree, run wl goal approve ${GOAL}`,
    ])
    expect(events().at(-1)).toMatchObject({
      ...{ type: 'goal.checked', ready: true },
      reading: { commit: run(repo, 'git', ['rev-parse', 'HEAD']) },
    })
    // The checkout of the measure is gone, and the file of the person is as they left it.
    expect(run(repo, 'git', ['worktree', 'list']).split('\n')).toHaveLength(1)
    expect(readFileSync(join(repo, 'page-weight'), 'utf8')).toBe('1 KB\n')
  })

  it.each<[string, GoalParts, Record<string, string>, string]>([
    [
      'a goal that is met',
      { measure: '- [ ] Light — checked by metric "page-weight" at most 500' },
      {},
      `page-weight is already at most 500: 412 KB. Agree a target that is not met yet, or end it with wl drop ${GOAL} "<why>".`,
    ],
    [
      'a guardrail that is broken',
      {},
      { 'page-errors': '2\n' },
      'The guardrail page-errors is already broken: 2, and it has to stay at most 0.',
    ],
    [
      'a command that prints no number',
      {},
      { 'page-weight': 'heavy\n' },
      'page-weight could not be read: its command printed no number.',
    ],
    [
      'units that cannot be compared',
      { gain: 'Smallest gain: 5 MB' },
      {},
      'The smallest gain is in MB, and page-weight is in KB.',
    ],
    ['a date in the past', { until: 'Until: 2026-12-01' }, {}, '2026-12-01 is in the past.'],
  ])('refuses %s, with what to do', async (_name, parts, files, message) => {
    const { invoke, goal } = await writtenGoal(parts, files)
    const { code, err } = await invoke(...check)
    expect(code).toBe(1)
    expect(err).toContain('The goal cannot be agreed yet:')
    expect(err).toContain(message)
    expect(goal()?.checked?.ready ?? false).toBe(false)
    expect((await invoke('goal', 'approve', GOAL)).code).not.toBe(0)
  })

  it('refuses a measure whose noise is larger than the smallest gain', async () => {
    const { invoke, bind, env, store } = await writtenGoal()
    env.COUNT_FILE = join(store, 'count')
    await bind(
      'page-weight',
      'command',
      'echo x >> "$COUNT_FILE"; echo $((400 + 10 * $(wc -l < "$COUNT_FILE")))',
    )
    const { code, err } = await invoke(...check)
    expect(code).toBe(1)
    expect(err).toContain(
      'page-weight is too noisy to decide anything: the same files gave 410, 420, 430, and the smallest gain is 5.',
    )
  })

  it('refuses a goal that nobody wrote yet, and one read on a commit by a person', async () => {
    const { invoke } = goalProject()
    await invoke('goal', 'start', GOAL, 'A light page')
    expect(await invoke(...check)).toMatchObject({ code: 3 })
    const written = await writtenGoal()
    const said = await written.invoke(...check, '--metric', 'page-weight', '--value', '9')
    expect(said.code).toBe(3)
  })

  it('takes the number of a person after a release, one at a time', async () => {
    const { bind, invoke, json, repo, env } = await writtenGoal({
      read: 'Read: after each release',
    })
    await bind('page-weight', 'person', 'the monthly report')
    const first = await invoke(...check)
    expect(first.code).toBe(0)
    expect(first.out).toContain('page-weight: waits for its value')
    expect(first.out).toContain(
      `Next: ask the person for page-weight, then run wl goal check ${GOAL} --metric page-weight --value "<number>"`,
    )
    expect((await invoke('goal', 'approve', GOAL)).code).toBe(3)
    expect((await invoke(...check, '--metric', 'page-errors', '--value', '3')).code).toBe(3)
    expect((await invoke(...check, '--metric', 'visits', '--value', '3')).code).toBe(3)
    expect((await invoke(...check, '--metric', 'page-weight', '--value', 'many')).code).toBe(2)
    const value = [...check, '--metric', 'page-weight', '--value', '390 KB']
    await refusedElsewhere('goal/command 1', value, { cwd: repo, env })
    const said = await json(...value)
    expect(said).toMatchObject({
      ready: true,
      reading: { measure: { value: 390, unit: 'KB', evidence: 'declared by the person' } },
    })
    // What they said is still there for the next check of the same day.
    expect((await json(...check)).reading.measure.value).toBe(390)
  })
})

describe('wl goal approve', () => {
  it('agrees what was measured, once', async () => {
    const { invoke, events, json } = await writtenGoal()
    expect((await invoke('goal', 'approve', GOAL)).code).toBe(3)
    await invoke(...check)
    const { code, out } = await invoke('goal', 'approve', GOAL)
    expect(code).toBe(0)
    expect(out).toContain(
      `Agreed: ${GOAL}, from 412 KB to at most 200, in at most 5 attempts until 2099-12-31.`,
    )
    expect((await json('goal', 'approve', GOAL)).already).toBe(true)
    expect(events().filter(({ type }) => type === 'goal.agreed')).toHaveLength(1)
  })

  it('wants another look when the goal changed after it was measured', async () => {
    const { invoke, write } = await writtenGoal()
    await invoke(...check)
    write({ attempts: 'Attempts: 50' })
    const { code, err } = await invoke('goal', 'approve', GOAL)
    expect(code).toBe(3)
    expect(err).toContain(`${GOAL} changed after it was measured.`)
  })

  it('goes on with what was agreed until the person agrees again', async () => {
    const { invoke, bind, commit, json, write } = await agreedGoal()
    commit({ 'page-weight': '318 KB\n' })
    await bind('page-weight', 'command', 'echo 1')
    const shown = await invoke('goal', GOAL)
    expect(shown.out).toContain('page-weight: 318 KB, from 412.')
    expect(shown.out).toContain(
      'Changed since it was agreed: how the measure is read. What was agreed counts until the person agrees again.',
    )
    await bind('page-weight', 'command', 'cat page-weight')
    // Another limit keeps the first number. Another target starts to count again.
    write({ attempts: 'Attempts: 8' })
    expect((await json(...check)).changed).toEqual(['the limits'])
    await invoke('goal', 'approve', GOAL)
    expect(await json('goal', GOAL)).toMatchObject({
      ...{ from: { value: 412 }, number: { value: 318 }, attempts: { used: 0, limit: 8 } },
    })
    write({ measure: '- [ ] Light — checked by metric "page-weight" at most 100' })
    await invoke(...check)
    await invoke('goal', 'approve', GOAL)
    expect((await json('goal', GOAL)).from).toBeUndefined()
  })
})

describe('wl goal', () => {
  it('reads again only when the default branch has something new', async () => {
    const { invoke, commit, events } = await agreedGoal()
    const reads = () => events().filter(({ type }) => type === 'goal.read').length
    expect((await invoke('goal', GOAL)).out).toContain(
      'page-weight: 412 KB. The goal is at most 200. 0 of 5 attempts, until 2099-12-31.',
    )
    expect(reads()).toBe(0)
    commit({ 'page-weight': '318 KB\n' })
    await invoke('goal', GOAL)
    expect((await invoke('goal', GOAL)).out).toContain('page-weight: 318 KB, from 412.')
    expect(reads()).toBe(1)
  })

  it('says that a number could not be read, and keeps the last one', async () => {
    const { json, commit } = await agreedGoal()
    commit({ 'page-weight': 'heavy\n' })
    const shown = await json('goal', GOAL)
    expect(shown).toMatchObject({ state: 'open', number: { value: 412 } })
    expect(shown.reading.measure).toMatchObject({ value: null, state: 'no data' })
  })

  it('is met by a reading of the default branch, with its guardrails in place', async () => {
    const { json, invoke, commit, goal } = await agreedGoal()
    commit({ 'page-weight': '190 KB\n', 'page-errors': '1\n' })
    expect((await json('goal', GOAL)).state).toBe('open')
    commit({ 'page-errors': '0\n' })
    const { out } = await invoke('goal', GOAL)
    expect(out).toContain('Met. page-weight: 190 KB, from 412. The goal was at most 200.')
    expect(goal()?.ended).toMatchObject({ reason: 'met', number: { value: 190, unit: 'KB' } })
  })

  it('ends past its date, and can be agreed again with another one', async () => {
    const { invoke, json, later, write } = await agreedGoal({ until: 'Until: 2027-02-01' })
    later(60)
    expect((await json('goal')).goals[0]).toMatchObject({ ended: 'past its date' })
    const { out } = await invoke('goal', GOAL)
    expect(out).toContain('Ended past its date. page-weight: 412 KB.')
    expect(out).toContain(`run wl goal check ${GOAL}.`)
    write({ until: 'Until: 2027-06-01' })
    expect((await invoke('goal', 'approve', GOAL)).code).toBe(3)
    await invoke(...check)
    expect((await invoke('goal', 'approve', GOAL)).code).toBe(0)
    expect((await json('goal', GOAL)).state).toBe('open')
  })

  it('lists them all, and says how to start one', async () => {
    expect((await goalProject().invoke('goal')).out).toContain('Start one with wl goal start')
    const { invoke } = await agreedGoal()
    expect((await invoke('goal')).out).toMatch(new RegExp(`^${GOAL} {2}page-weight: 412 KB\\.`))
  })
})

describe('the other commands', () => {
  it('ends it by the person, and says so only once', async () => {
    const { invoke, json, goal } = await agreedGoal()
    expect(await json('done', GOAL, '--note', 'Light enough')).toMatchObject({
      ...{ slug: GOAL, result: 'page-weight at 412 KB', note: 'Light enough' },
    })
    expect(goal()?.ended).toMatchObject({ reason: 'done', note: 'Light enough' })
    expect((await invoke('done', GOAL)).out).toContain(`Already ended: ${GOAL}`)
    expect((await invoke('goal', GOAL)).out).toContain('Ended by the person (Light enough).')
  })

  it('drops one that was never agreed, for good', async () => {
    const { invoke, json, goal } = await writtenGoal()
    expect((await invoke('done', GOAL)).code).toBe(3)
    expect((await json('drop', GOAL, 'No longer needed')).reason).toBe('No longer needed')
    expect(goal()?.ended).toMatchObject({ reason: 'dropped', note: 'No longer needed' })
    expect((await invoke('drop', GOAL, 'Another reason')).out).toContain('Reason: No longer needed')
    expect((await invoke(...check)).code).toBe(3)
  })

  it('names it in wl status and wl next, before and after it is agreed', async () => {
    const { invoke, json } = await writtenGoal()
    expect((await invoke('status')).out).toContain(`Goal ${GOAL}:`)
    expect((await invoke('status')).out).toContain('It waits for your agreement.')
    expect((await invoke('next')).out).toContain(`The goal ${GOAL} is not agreed yet`)
    await invoke(...check)
    await invoke('goal', 'approve', GOAL)
    expect((await json('status')).goals).toMatchObject([{ slug: GOAL, state: 'open' }])
    expect((await json('status', GOAL)).goals).toHaveLength(1)
    expect((await json('next')).slug).toBe(GOAL)
    expect((await invoke('next')).out).toContain(`Goal ${GOAL}: page-weight: 412 KB.`)
    await invoke('done', GOAL)
    expect((await json('status')).goals).toBeUndefined()
    expect((await invoke('next')).out).not.toContain(GOAL)
  })

  it('tells its story and opens what was agreed', async () => {
    const { invoke, write } = await agreedGoal()
    write({ goal: 'Something else' })
    const { out } = await invoke('log', GOAL)
    expect(out).toContain('page-weight')
    expect((await invoke('log', '--since', '2020-01-01')).out).toContain(GOAL)
    expect((await invoke('open', GOAL, '--print')).out).toContain(
      'half of the visits come from a phone',
    )
  })

  it('is not taken for a change', async () => {
    const { invoke } = await agreedGoal()
    for (const args of [
      ['build', 'start', GOAL],
      ['pr', GOAL],
      ['learn', GOAL],
    ]) {
      const { code, err } = await invoke(...args)
      expect(code, args.join(' ')).toBe(3)
      expect(err).toContain(`wl goal ${GOAL} shows where it is.`)
    }
  })
})
