// What a goal keeps of its attempts: a short brief, no two at once, and nothing lost or counted twice (#605).
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { findRun } from '../../src/state/runs.js'
import { appendEvent } from '../../src/state/store.js'
import { back, repeatGoal, tryOnce } from './attempt-fixture.js'
import { GOAL } from './fixture.js'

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
