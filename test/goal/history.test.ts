// What a goal keeps of its attempts: a short brief, no two at once, and nothing lost or counted twice (#605).
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { findRun } from '../../src/state/runs.js'
import { appendEvent } from '../../src/state/store.js'
import { run } from '../helpers/temp.js'
import { type goalWithAttempts, repeatGoal } from './attempt-fixture.js'
import { GOAL } from './fixture.js'

type Project = Awaited<ReturnType<typeof goalWithAttempts>>

const tryOnce = async (project: Project, slug: string, weight: number) => {
  const brief = await project.build(slug, { 'page-weight': `${weight} KB\n` })
  await project.check(slug)
  return brief
}
const back = ({ repo }: Project) => run(repo, 'git', ['switch', '--quiet', 'main'])

describe('a goal read on each commit', () => {
  const start = repeatGoal(undefined, { settings: { limit: 1, 'goal-patience': 99 } })

  it('starts each attempt from what the earlier ones achieved', async () => {
    const project = await start()
    const first = await tryOnce(project, 'compress-images', 409)
    expect(first).toContain('This is attempt 1 of 5')
    const second = await tryOnce(project, 'lazy-comments', 500)
    expect(second).toContain('Now page-weight is 412 KB. The goal is at most 200')
    expect(second).toContain(
      '- compress-images: 412 → 409 KB, not proposed: less than the smallest gain of 5.',
    )
    expect(second).toContain('Tried: The home page loads less with compress-images.')
    expect(second).toContain('Changed: page-weight.')
    expect(second).toContain('This is attempt 2 of 5')
  })

  it('keeps the brief short however many there are', async () => {
    const project = await start()
    const { store, repo, goal } = project
    // Attempts of a year, written as wl records them.
    const add = (from: number, to: number) => {
      for (let number = from; number < to; number++) {
        const slug = `attempt-${number}`
        const id = `${slug}-20261201-000000-abcdef`
        const event = (value: Parameters<typeof appendEvent>[3]) =>
          appendEvent(store, id, repo, value)
        event({
          ...{ type: 'plan.started', slug, idea: slug, issue: null, workType: 'feat' },
          goalOf: { run: goal()?.id ?? '', slug: GOAL },
        } as Parameters<typeof appendEvent>[3])
        event({ type: 'build.started', branch: `wl/${slug}`, base: 'main', limit: 1 } as Parameters<
          typeof appendEvent
        >[3])
        event({ type: 'run.dropped', reason: 'It brought nothing. '.repeat(40) })
      }
    }
    project.write({ attempts: 'Attempts: 99' })
    await project.must('goal', 'check', GOAL)
    await project.must('goal', 'approve', GOAL)
    add(0, 6)
    const few = await project.must('plan', 'start', 'one-more', '--for', GOAL, 'Another')
    await project.must('drop', 'one-more', 'Only a test')
    add(6, 40)
    const many = await project.must('plan', 'start', 'two-more', '--for', GOAL, 'Another')
    expect(many).toContain('the last 5 of 40')
    expect(Math.abs(many.length - few.length)).toBeLessThan(40)
    expect(many.length).toBeLessThan(4000)
  })

  it('is in the object of the page, with each attempt and its number', async () => {
    const project = await start()
    await tryOnce(project, 'compress-images', 409)
    back(project)
    const id = project.goal()?.id
    const { goals, work } = await project.json('view')
    expect(goals).toEqual([
      expect.objectContaining({
        ...{ run: id, slug: GOAL, state: 'open', start: 412, unit: 'KB' },
        line: { limit: 'at most', value: 200 },
        attempts: [
          expect.objectContaining({
            ...{ slug: 'compress-images', title: 'Try compress-images' },
            ...{ result: 'none', value: 409 },
          }),
        ],
      }),
    ])
    // An attempt that was not proposed is over, and it still says what it was for.
    expect(work).toEqual([expect.objectContaining({ slug: 'compress-images', goal: id })])
  })

  it('has one attempt at a time', async () => {
    const project = await start()
    await project.build('compress-images', { 'page-weight': '318 KB\n' })
    back(project)
    const { code, err } = await project.invoke(
      'plan',
      'start',
      'smaller-fonts',
      '--for',
      GOAL,
      'Another',
    )
    expect(code).toBe(3)
    expect(err).toContain('lighter-home has an attempt that is not over: compress-images')
    // The other half of the person's work is one action, and not two.
    expect((await project.invoke('next')).out).not.toContain('/wl-goal')
  })

  it.each([
    ['before the end was recorded', 1],
    ['before the check was recorded', 2],
  ])('neither loses nor repeats an attempt cut %s', async (_name, lost) => {
    const project = await start()
    await tryOnce(project, 'compress-images', 409)
    const id = findRun(project.store, project.repo, 'compress-images')?.id ?? ''
    const file = join(project.store, 'runs', id, 'events.jsonl')
    const lines = readFileSync(file, 'utf8').trimEnd().split('\n')
    expect(lines.at(-1)).toContain('"run.dropped"')
    writeFileSync(file, `${lines.slice(0, -lost).join('\n')}\n`)
    if (lost === 2) await project.check('compress-images')
    back(project)
    for (let time = 0; time < 2; time++)
      expect((await project.json('goal', GOAL)).history).toMatchObject([
        { slug: 'compress-images', result: 'none', after: { value: 409 } },
      ])
    const ends = project.eventsOf('compress-images').filter(({ type }) => type === 'run.dropped')
    expect(ends).toHaveLength(1)
  })
})

describe('the end of a goal', () => {
  const start = repeatGoal(undefined, { settings: { limit: 1 } })

  it('comes after two attempts without a gain, and a new idea of the person goes on', async () => {
    const project = await start()
    await tryOnce(project, 'compress-images', 409)
    await tryOnce(project, 'lazy-comments', 410)
    back(project)
    const over = await project.must('goal', GOAL)
    expect(over).toContain('Ended with no progress.')
    expect(over).toContain('wl goal lighter-home --continue "<idea>"')
    expect(
      (await project.invoke('plan', 'start', 'smaller-fonts', '--for', GOAL, 'Another')).code,
    ).toBe(3)
    expect(await project.must('goal', GOAL, '--continue', 'Load the comments later')).toContain(
      'The person wants to try: Load the comments later',
    )
    const brief = await project.must('plan', 'start', 'smaller-fonts', '--for', GOAL, 'Another')
    expect(brief).toContain('The person wants to try: Load the comments later')
    expect(brief).toContain('This is attempt 3 of 5')
  })

  it('comes when no attempt is left', async () => {
    const project = await start()
    project.write({ attempts: 'Attempts: 1' })
    await project.must('goal', 'check', GOAL)
    await project.must('goal', 'approve', GOAL)
    await tryOnce(project, 'compress-images', 318)
    await project.commitBuild('compress-images')
    await project.merge('compress-images')
    expect(await project.must('goal', GOAL)).toContain('Ended with no more attempts.')
    expect(project.goal()?.ended).toMatchObject({
      reason: 'no more attempts',
      number: { value: 318 },
    })
  })

  it('is met only on the default branch, and says when a later change takes it back', async () => {
    const project = await start()
    await tryOnce(project, 'compress-images', 190)
    back(project)
    expect((await project.json('goal', GOAL)).state).toBe('open')
    run(project.repo, 'git', ['switch', '--quiet', project.run('compress-images')?.branch ?? ''])
    await project.commitBuild('compress-images')
    back(project)
    expect((await project.json('goal', GOAL)).state).toBe('open')
    run(project.repo, 'git', ['switch', '--quiet', project.run('compress-images')?.branch ?? ''])
    await project.merge('compress-images')
    expect(await project.must('goal', GOAL)).toContain('Met. page-weight: 190 KB, from 412.')
    project.commit({ 'page-weight': '260 KB\n' })
    run(project.repo, 'git', ['push', '--quiet', 'origin', 'main'])
    const spoiled = await project.must('goal', GOAL)
    expect(spoiled).toContain('Met, and a later change took it back. page-weight: 260 KB')
    expect(spoiled).toContain('--continue')
    await project.must('goal', GOAL, '--continue', 'Take the new banner out')
    expect((await project.json('goal', GOAL)).state).toBe('open')
  })
})

describe('a goal read after each release', () => {
  const start = repeatGoal({ read: 'Read: after each release' })

  it('waits for the number of the attempt before the next one', async () => {
    const project = await start()
    await project.build('compress-images', { 'page-weight': '318 KB\n' })
    // The number means nothing before people use the change, so nothing is compared here.
    expect((await project.check('compress-images')).code).toBe(0)
    await project.commitBuild('compress-images')
    // Merged a week ago, so its number is due today.
    await project.merge('compress-images', new Date(Date.now() - 8 * 864e5))
    const refused = await project.invoke('plan', 'start', 'smaller-fonts', '--for', GOAL, 'Another')
    expect(refused.code).toBe(3)
    expect(refused.err).toContain('compress-images, released, and waits for its number')
    expect(refused.err).toContain('read its number with wl learn compress-images when it is due')
    await project.must('learn', 'compress-images')
    const shown = await project.must('goal', GOAL)
    expect(shown).toContain('page-weight: 318 KB, from 412.')
    expect(shown).toContain('  1  compress-images  412 → 318 KB  released')
    await project.must('goal', GOAL)
    const reads = project.events().filter(({ type }) => type === 'goal.read')
    expect(reads).toHaveLength(1)
    expect(
      (await project.invoke('plan', 'start', 'smaller-fonts', '--for', GOAL, 'Another')).code,
    ).toBe(0)
  })
})
