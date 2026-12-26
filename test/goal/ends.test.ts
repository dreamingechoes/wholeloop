// How a goal ends, and what it waits for when its number only means something after a release (#605).
import { describe, expect, it } from 'vitest'
import { refusedElsewhere } from '../helpers/elsewhere.js'
import { run } from '../helpers/temp.js'
import { back, repeatGoal, tryOnce } from './attempt-fixture.js'
import { GOAL } from './fixture.js'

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
    const idea = ['goal', GOAL, '--continue', 'Load the comments later']
    await refusedElsewhere('goal/command 3', idea, { cwd: project.repo, env: project.env })
    expect(await project.must(...idea)).toContain(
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
    await project.merge('compress-images', 6)
    const refused = await project.invoke('plan', 'start', 'smaller-fonts', '--for', GOAL, 'Another')
    expect(refused.code).toBe(3)
    expect(refused.err).toContain('compress-images, released, and waits for its number')
    expect(refused.err).toContain('read its number with wl learn compress-images when it is due')
    // Its number is due on the seventh day, and not one before.
    await project.must('learn', 'compress-images')
    expect(await project.must('goal', GOAL)).toContain('released, and waits for its number')
    project.later(1)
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
