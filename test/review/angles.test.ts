// One command reviews a change with a reviewer for each question, and wl counts what they found.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { angleNamed, DEFAULT_ANGLES } from '../../src/review/angles.js'
import { git, gitWorktrees } from '../../src/shared/git.js'
import { findRun } from '../../src/state/runs.js'
import { titleTests } from '../helpers/flow.js'
import { ready } from '../run/review-fixture.js'
import {
  asked,
  BRANCH,
  branch,
  FOUND,
  heard,
  lastReview,
  requestOn,
  told,
} from './angles-fixture.js'

const run = ['review', 'run', BRANCH]
const NAMES = DEFAULT_ANGLES.split(',')

describe('a review from several angles', () => {
  it('asks each reviewer one question, at the same time, and shows one report', async () => {
    const f = await branch()
    const { code, result, err } = await f.invoke(
      run,
      told({
        ...Object.fromEntries(NAMES.map((name) => [name, { wait: 400 }])),
        correctness: { wait: 400, findings: [FOUND, { ...FOUND, note: 'A tab stays.' }] },
        'correctness/refute': { verdicts: { 2: ['refuted', 'titles.js:2 removes tabs.'] } },
        tests: { wait: 400, findings: [{ ...FOUND, level: 'minor', note: 'No test.' }] },
      }),
    )
    expect(code, err).toBe(0)
    expect(result.result).toMatchObject({
      state: 'complete',
      scores: [
        { angle: 'correctness', score: 5 },
        { angle: 'security', score: 10 },
        { angle: 'guidelines', score: 10 },
        { angle: 'tests', score: 10 },
      ],
      findings: [{ number: 1, angle: 'correctness', verdict: 'confirmed', note: FOUND.note }],
      leftOut: { minor: 1, refuted: 1, apart: 0 },
    })
    expect(err).toContain(`Reviewing ${BRANCH} from 4 angles, with up to 8 turns`)
    expect(err).toMatch(/security +opencode fixture\/local/)
    expect(err).toContain('Usually: not enough to compare yet (no reviews with these angles')
    // A minor finding needs no second look.
    expect(asked(f).sort()).toEqual([...NAMES, 'correctness/refute'].sort())
    const readers = heard(f).filter(({ angle }) => angle && !angle.includes('/'))
    for (const { angle, prompt, files, cwd } of readers) {
      for (const name of NAMES)
        expect(prompt.includes(angleNamed(name)?.question)).toBe(name === angle)
      expect(files[0]).toContain('collapse the spaces of a title')
      expect(files[1]).toContain("+const join = ' '")
      expect(cwd).not.toBe(f.root)
    }
    // All of them were at work before the first one ended.
    const ends = heard(f).filter(({ ended }) => ended && !ended.includes('/'))
    expect(Math.max(...readers.map(({ at }) => at))).toBeLessThan(
      Math.min(...ends.map(({ at }) => at)),
    )
    // The second reviewer hears what was said, and not who said it or what others found.
    const second = heard(f).find(({ angle }) => angle === 'correctness/refute')
    expect(second.prompt).toContain('1. titles.js:2, serious: It joins with a space.')
    expect(second.prompt).toContain('2. titles.js:2, serious: A tab stays.')
    expect(second.prompt).not.toContain('No test.')
    // Its checkout goes away, and the branch of the person never moved.
    expect(gitWorktrees(f.root)).toHaveLength(1)
    expect(result.review.angles[0].turns).toMatchObject([
      { client: 'opencode', model: 'fixture/local', tokens: 4 },
      { refutes: true, tokens: 4 },
    ])
  })

  it('works on as many at once as the setting says', async () => {
    const f = await branch()
    await f.invoke(['config', 'set', 'review-parallel', '1', '--user'])
    await f.invoke([...run, '--angles', 'security,tests'], told({ security: { wait: 200 } }))
    const [first, end, second] = heard(f).filter(({ angle, ended }) => angle || ended)
    expect([first.angle, end.ended, second.angle]).toEqual(['security', 'security', 'tests'])
  })

  it('counts a line outside the change only with the reason', async () => {
    const f = await branch()
    const far = { ...FOUND, line: 12 }
    const { result } = await f.invoke(
      [...run, '--angles', 'correctness'],
      told({
        correctness: {
          findings: [
            { ...far, note: 'It was always so.' },
            { ...far, level: 'important', note: 'It gets a text now.', because: 'join is a text.' },
          ],
        },
      }),
    )
    expect(result.result).toMatchObject({
      scores: [{ score: 8 }],
      findings: [{ note: 'It gets a text now.', because: 'join is a text.' }],
      leftOut: { apart: 1 },
    })
    expect(heard(f).at(-2).prompt).toContain('The line is not in the change')
    const text = await f.text(['review', 'show', BRANCH])
    expect(text).toContain('Not counted: its line is not in the change, and nobody said why.')
    expect(text).toContain('1. serious: titles.js:12')
  })
})

describe('what a reviewer may do', () => {
  it('records its own answer and nothing else', async () => {
    const f = await branch()
    const place = ['--file', 'titles.js', '--line', '2', '--note', 'x']
    await f.invoke(
      [...run, '--angles', 'tests'],
      told({
        tests: {
          calls: [
            ['check'],
            ['build', 'commit', 'spaces', '--message', 'fix: x'],
            ['pr', 'spaces'],
            ['review', 'finish', '<id>', '--post'],
            ['review', 'finish', 'review-other'],
            ['review', 'verdict', '<id>', '1', 'refuted', '--note', 'x'],
            ['config', 'set', 'run-review', 'off'],
            ['review', 'finding', '<id>', ...place],
            [
              'review',
              'finding',
              '<id>',
              '--level',
              'serious',
              ...place.map((part) => (part === '2' ? '900' : part)),
            ],
          ],
        },
        'tests/refute': {},
      }),
    )
    const calls = heard(f).filter(({ called }) => called)
    expect(calls.map(({ status }) => status)).toEqual([3, 3, 3, 3, 3, 3, 3, 2, 1])
    expect(calls[0].said).toMatch(
      /only read files and record its answer\.\nNext: use only wl review finding review-\S+ or/,
    )
    expect(calls.at(-1).said).toContain('titles.js has no line 900 in the reviewed commit.')
  })

  it('makes the review not count when it changes a file', async () => {
    const f = await branch()
    const { code, result } = await f.invoke(
      [...run, '--angles', 'correctness,tests'],
      told({ correctness: { edits: true }, tests: { wait: 300 } }),
    )
    expect(code).toBe(3)
    expect(result.message).toBe(
      'A reviewer changed files in its checkout, so this review does not count.',
    )
    expect(lastReview(f).angles.map(({ score }) => score)).toEqual([null, null])
    expect(lastReview(f)).not.toHaveProperty('finished')
    expect(readFileSync(join(f.root, 'titles.js'), 'utf8')).not.toContain('edited')
  })

  it('needs a reason to refute a finding', async () => {
    const f = await branch()
    await f.invoke(
      [...run, '--angles', 'tests'],
      told({
        tests: { findings: [FOUND] },
        'tests/refute': {
          calls: [
            ['review', 'verdict', '<id>', '1', 'refuted'],
            ['review', 'verdict', '<id>', '7', 'unsure'],
            ['review', 'finding', '<id>', '--level', 'minor'],
          ],
          verdicts: { 1: ['unsure', ''] },
        },
      }),
    )
    const calls = heard(f).filter(({ called }) => called)
    expect(calls.map(({ status }) => status)).toEqual([1, 1, 3])
    expect(lastReview(f).angles[0]).toMatchObject({ score: 5, findings: [{ verdict: 'unsure' }] })
  })
})

describe('what can be reviewed', () => {
  it('reads a build before its commit, with exactly the files that passed', async () => {
    const { f, slug } = await ready()
    const { root, store } = f
    expect((await f.invoke(['build', 'start', slug])).code).toBe(0)
    const work = join(root, findRun(store, root, slug)?.worktree ?? '')
    writeFileSync(join(work, 'titles.js'), "module.exports = (v) => v.trim().replace(/ +/g, ' ')\n")
    writeFileSync(
      join(work, 'titles.test.js'),
      titleTests("test('collapses spaces', () => assert.equal(title('a  b'), 'a b'))"),
    )
    writeFileSync(f.log, '')
    expect((await f.invoke(['review', 'run', slug])).result.message).toContain('have not passed')
    const checked = await f.invoke(['check', '--for', slug])
    expect(checked.code, JSON.stringify(checked.result)).toBe(0)
    await f.invoke(['config', 'set', 'review-model', '', '--user'])
    const { code, result, err } = await f.invoke(
      ['review', 'run', slug, '--angles', 'tests'],
      told({ tests: { findings: [{ ...FOUND, line: 1 }] } }),
    )
    expect(code, err).toBe(0)
    expect(result.review).toMatchObject({ target: `run:${slug}`, url: null })
    const [read] = heard(f).filter(({ angle }) => angle === 'tests')
    expect(read.files[0]).toContain('## Acceptance criteria')
    expect(git(root, ['show', `${result.review.head}:titles.js`])).toContain(' +')
    // It is not a commit of the build, and no branch has it.
    expect(findRun(store, root, slug)).toMatchObject({ phase: 'building' })
    expect(git(root, ['branch', '--contains', result.review.head]).trim()).toBe('')
    writeFileSync(join(work, 'titles.js'), '// not checked\n')
    const refused = await f.invoke(['review', 'run', slug])
    expect(refused).toMatchObject({ code: 3 })
    expect(refused.result.message).toContain('have not passed the checks as they are now.')
  })

  it.each(['github', 'gitlab'] as const)(
    'reads a request on %s, and only publishes what counted',
    async (host) => {
      const f = await branch()
      const posted = await requestOn(f, host)
      const { url } = posted
      const { code, result, err } = await f.invoke(
        ['review', 'run', url, '--angles', 'correctness,tests'],
        {
          ...posted.env,
          ...told({
            correctness: {
              findings: [FOUND, { ...FOUND, level: 'minor', note: 'A name is long.' }],
            },
            tests: { findings: [{ ...FOUND, note: 'It is tested.' }] },
            'tests/refute': { verdicts: { 1: ['refuted', 'titles.test.js:3 has it.'] } },
          }),
        },
      )
      expect(code, err).toBe(0)
      expect(result.review).toMatchObject({ url, target: expect.stringContaining('7') })
      expect(result.next).toContain(`wl review finish ${result.review.id} --post`)
      expect(posted.written()).toEqual([])
      const done = await f.invoke(['review', 'finish', result.review.id, '--post'], posted.env)
      expect(done.code, done.err).toBe(0)
      const text = JSON.stringify(posted.written())
      expect(text).toContain(FOUND.note)
      expect(text).toContain('- correctness: 5, 1 serious')
      expect(text).not.toContain('wl review show')
      expect(text).not.toContain('It is tested.')
      expect(text).not.toContain('A name is long.')
    },
  )
})

it.each([
  [[...run, '--angles', 'speed'], 3, 'There is no angle named speed.'],
  [['config', 'set', 'review-angles', 'securty'], 3, 'Did you mean security?'],
  [['config', 'set', 'review.speed.model', 'x'], 3, 'There is no angle named speed.'],
  [['config', 'set', 'review-parallel', '9'], 3, 'from 1 to 8'],
  [['review', 'show', 'nothing'], 3, 'No review of nothing from several angles'],
  [['review', 'verdict', 'x', '1', 'refuted'], 3, 'Only the second reviewer'],
])('refuses %j', async (args, code, message) => {
  const f = await branch()
  const refused = await f.invoke(args)
  expect(refused.code).toBe(code)
  expect(refused.result.message).toContain(message)
})
