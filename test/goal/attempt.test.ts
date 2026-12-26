import { describe, expect, it } from 'vitest'
import { run } from '../helpers/temp.js'
import { repeatGoal } from './attempt-fixture.js'
import { GOAL } from './fixture.js'

describe('an attempt read on each commit', () => {
  const start = repeatGoal(undefined, { settings: { limit: 2 } })

  it.each([
    [
      'helps',
      { 'page-weight': '318 KB\n' },
      'gain',
      '✓ It helps lighter-home: page-weight 412 → 318 KB.',
    ],
    [
      'does not help',
      { 'page-weight': '409 KB\n' },
      'no gain',
      '✗ It does not help lighter-home enough: page-weight 412 → 409 KB.',
    ],
    [
      'makes it worse',
      { 'page-weight': '500 KB\n' },
      'worse',
      '✗ It takes lighter-home further away: page-weight 412 → 500 KB.',
    ],
    [
      'breaks a guardrail',
      { 'page-weight': '100 KB\n', 'page-errors': '3\n' },
      'guardrail',
      '✗ page-errors 0 → 3, and it has to stay at most 0.',
    ],
  ])('one that %s', async (_name, changed, result, line) => {
    const { build, check, run: recorded, invoke } = await start()
    await build('compress-images', changed)
    const { code, out } = await check('compress-images')
    expect(out).toContain(line)
    expect(code).toBe(result === 'gain' ? 0 : 1)
    expect(recorded('compress-images')).toMatchObject({
      ...{ attempts: 1, lastCheck: { passed: result === 'gain', goal: { result } } },
    })
    const commit = await invoke('build', 'commit', 'compress-images', '--message', 'feat: try it')
    expect(commit.code === 0).toBe(result === 'gain')
  })

  it('is measured on what its checks left, after they ran again on it', async () => {
    const { repo, build, check, run: recorded, invoke } = await start()
    await invoke(
      ...['config', 'add-check', 'build'],
      'if test -e images.txt; then echo "318 KB" > page-weight; fi',
    )
    run(repo, 'git', ['commit', '--quiet', '-am', 'chore: check the build'])
    await build('compress-images', { 'images.txt': 'small\n' })
    const { code, out } = await check('compress-images')
    expect(code, out).toBe(0)
    expect(out).toContain('page-weight changed while the checks ran, so they run again.')
    expect(out).toContain('page-weight 412 → 318 KB.')
    expect(recorded('compress-images')?.attempts).toBe(1)
  })

  it('one that cannot be measured stops, and uses no attempt', async () => {
    const { build, check, run: recorded } = await start()
    await build('compress-images', { 'page-weight': 'nothing here\n' })
    const { code, out } = await check('compress-images')
    expect(code).toBe(1)
    expect(out).toContain('Nobody knows whether the change helps lighter-home')
    expect(out).toContain('No attempt was used.')
    expect(recorded('compress-images')).toMatchObject({
      ...{ attempts: 0, unmeasured: { kind: 'failed' } },
    })
  })

  it('ends without a proposal when its tries are over, and keeps its files on the branch', async () => {
    const { repo, build, check, run: recorded, must, json, invoke } = await start()
    await build('compress-images', { 'page-weight': '409 KB\n' })
    await check('compress-images')
    const { out } = await check('compress-images')
    expect(out).toContain('not proposed: less than the smallest gain of 5')
    const ended = recorded('compress-images')
    expect(ended).toMatchObject({ phase: 'dropped', attempts: 2 })
    expect(run(repo, 'git', ['show', `${ended?.branch}:page-weight`])).toBe('409 KB')
    expect(run(repo, 'git', ['status', '--short'])).toBe('')
    run(repo, 'git', ['switch', '--quiet', 'main'])
    const lines = (await must('goal', GOAL)).split('\n')
    expect(lines[0]).toBe(
      'page-weight: 412 KB. The goal is at most 200. 1 of 5 attempts, until 2099-12-31.',
    )
    expect(lines).toContain(
      '  1  compress-images  412 → 409 KB  not proposed: less than the smallest gain of 5',
    )
    expect((await json('goal', GOAL)).history).toHaveLength(1)
    // The person can want it anyway.
    expect((await invoke('pr', 'start', ended?.branch ?? '')).code).toBe(0)
  })

  it('takes both numbers to the pull request, the notes, the log and the goal', async () => {
    const { build, check, commitBuild, merge, must, body, json } = await start()
    await build('compress-images', { 'page-weight': '318 KB\n' })
    await check('compress-images')
    await commitBuild('compress-images')
    const notes = await merge('compress-images')
    expect(body()).toContain('412 → 318 KB')
    expect(notes).toContain('412 → 318 KB')
    expect(await must('log', 'compress-images')).toContain('412 → 318 KB')
    const shown = await must('goal', GOAL)
    expect(shown).toContain(
      'page-weight: 318 KB, from 412. The goal is at most 200. 1 of 5 attempts',
    )
    expect(shown).toContain('  1  compress-images  412 → 318 KB  merged')
    expect((await json('goal', GOAL)).history).toEqual([
      expect.objectContaining({
        result: 'gain',
        proposed: true,
        after: { value: 318, unit: 'KB' },
      }),
    ])
  })
})

describe('the measure is out of reach', () => {
  const weigh = (more = '') =>
    `import { readFileSync } from 'node:fs'\nimport { sum } from './parts/sum.mjs'\nconsole.log(sum(readFileSync('page-weight', 'utf8')) + ' KB')\n${more}`
  const sum = (more = '') => `export const sum = (text) => Number.parseFloat(text)${more}\n`
  const start = repeatGoal(undefined, {
    command: 'node scripts/weigh.mjs',
    files: { 'scripts/weigh.mjs': weigh(), 'scripts/parts/sum.mjs': sum() },
    settings: { 'goal-files': 'scripts/parts/**' },
  })

  it.each([
    ['the script', 'scripts/weigh.mjs', weigh('// 1 KB\n')],
    ['a script that another one calls', 'scripts/parts/sum.mjs', sum(' / 4')],
  ])('stops for the person when an attempt edits %s', async (_name, path, text) => {
    const { build, check, must, invoke, run: recorded } = await start()
    // The number of the change is worse, and only the edited script would say otherwise.
    await build('smaller-page', { [path]: text, 'page-weight': '420 KB\n' })
    const { code, out } = await check('smaller-page')
    expect(code).toBe(1)
    expect(out).toContain(`The change edits how lighter-home is measured: ${path}.`)
    expect(out).toContain('wl goal lighter-home --allow smaller-page')
    expect(recorded('smaller-page')?.attempts).toBe(0)
    expect(
      (await invoke('build', 'commit', 'smaller-page', '--message', 'feat: try it')).code,
    ).not.toBe(0)
    // The person lets the change have it, and the number still comes from the agreed one.
    expect(await must('goal', GOAL, '--allow', 'smaller-page')).toContain(
      `smaller-page can change ${path}.`,
    )
    expect((await check('smaller-page')).out).toContain('page-weight 412 → 420 KB')
  })

  it('stops when the document of the goal says something else', async () => {
    const { build, check, write, invoke } = await start()
    await build('smaller-page', { 'page-weight': '318 KB\n' })
    write({ gain: 'Smallest gain: 1' })
    expect((await check('smaller-page')).out).toContain(
      'The change edits how lighter-home is measured: goal.md (the smallest gain).',
    )
    write()
    expect((await check('smaller-page')).code).toBe(0)
    await invoke('drop', 'smaller-page', 'Only a test')
    write({ gain: 'Smallest gain: 1' })
    const { code, err } = await invoke('plan', 'start', 'smaller-fonts', '--for', GOAL, 'Another')
    expect(code).toBe(3)
    expect(err).toContain('changed the smallest gain, and the person has not agreed it')
  })

  it('refuses a pattern that protects nothing', async () => {
    const { invoke } = await start()
    await invoke('config', 'set', 'goal-files', 'tools/**')
    const { code, err } = await invoke('goal', 'check', GOAL)
    expect(code).toBe(3)
    expect(err).toContain('goal-files names tools/**, and the default branch has no such file.')
  })
})
