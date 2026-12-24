import { existsSync, readFileSync, realpathSync, symlinkSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { expect, it } from 'vitest'
import { standaloneRun } from '../../measure/smoke/autonomy.js'
import { seededBrief, seededBriefReport } from '../../measure/smoke/brief.js'
import { writeExecutable } from '../../measure/smoke/executable.js'
import { prepareFixture } from '../../measure/smoke/fixture.js'
import type { Step } from '../../measure/smoke/run.js'
import { seededReport, seededReview } from '../../measure/smoke/seeded.js'
import { tempDir } from '../helpers/temp.js'

it('drives the standalone policy scenario through the shared native turns', async () => {
  const bin = tempDir()
  writeExecutable(join(bin, 'opencode'), readFileSync('test/fixtures/run/opencode.mjs', 'utf8'))
  const fixture = prepareFixture(process.cwd(), tempDir(), 'opencode')
  fixture.env.PATH = `${bin}${delimiter}${fixture.env.PATH}`
  fixture.env.WL_TEST_RUN_LOG = join(bin, 'turns')
  const steps: Step[] = []
  await standaloneRun(fixture, 'opencode', 'fixture/local', steps)
  expect(
    existsSync(join(fixture.env.OPENCODE_CONFIG_DIR ?? '', 'skills', 'wl-build', 'SKILL.md')),
  ).toBe(true)
  expect(existsSync(join(fixture.project, '.opencode', 'skills'))).toBe(false)
  expect(fixture.status()?.headless?.stop).toMatchObject({ reason: 'endpoint' })
  expect(fixture.pullRequest().isDraft).toBe(true)
  expect(steps[0]?.phase).toBe('draft')
})

it('installs the guide at the same canonical directory the smoke permits', () => {
  const real = realpathSync(tempDir())
  const alias = join(tempDir(), 'alias')
  symlinkSync(real, alias, 'dir')
  const fixture = prepareFixture(
    process.cwd(),
    alias,
    'opencode',
    undefined,
    join(process.cwd(), 'dist', 'wl.mjs'),
  )
  const skill = join(fixture.env.OPENCODE_CONFIG_DIR ?? '', 'skills')
  const guide = join(skill, 'wl-plan', 'references', 'spec-guide.md')
  expect(guide).toBe(realpathSync(guide))
  expect(readFileSync(guide, 'utf8')).toContain('checked by test')
  const config = JSON.parse(readFileSync(fixture.env.OPENCODE_CONFIG ?? '', 'utf8'))
  expect(
    config.permissions.filter(({ action }: { action: string }) => action === 'external_directory'),
  ).toEqual([
    { action: 'external_directory', resource: '*', effect: 'deny' },
    { action: 'external_directory', resource: join(skill, '*'), effect: 'allow' },
    { action: 'external_directory', resource: join(real, 'projects', '*'), effect: 'allow' },
  ])
})

it('reviews a seeded build without building it again, and reports what was found', async () => {
  const bin = tempDir()
  writeExecutable(join(bin, 'opencode'), readFileSync('test/fixtures/run/opencode.mjs', 'utf8'))
  const finding = { file: 'titles.js', line: 3, note: 'Three spaces still leave two.' }
  const cli = join(process.cwd(), 'dist', 'wl.mjs')
  const result = await seededReview(
    tempDir(),
    'missing-edge-case',
    'opencode',
    'fixture/reader',
    { compiledCli: cli },
    ({ env }) => {
      env.PATH = `${bin}${delimiter}${env.PATH}`
      env.WL_TEST_RUN_LOG = join(bin, 'turns')
      env.OPENCODE_DB = join(bin, 'records.db')
      env.WL_TEST_RUN_REVIEW = JSON.stringify([[finding]])
    },
  )
  expect(result).toMatchObject({ findings: [finding], tokens: 4, stop: 'Reached built.' })
  const turns = readFileSync(join(bin, 'turns'), 'utf8').match(/^\{"step":"[a-z]+"/gm)
  expect(turns).toEqual(['{"step":"review"'])
  expect(seededReport('fixture/reader', [result])).toContain(
    '- titles.js:3 — Three spaces still leave two.',
  )
})

it('reviews a seeded build of its own repository from several angles', async () => {
  const bin = tempDir()
  writeExecutable(join(bin, 'opencode'), readFileSync('test/fixtures/run/opencode.mjs', 'utf8'))
  const found = { level: 'serious', file: 'tasks.js', line: 24, note: 'Anybody can remove it.' }
  const result = await seededReview(
    tempDir(),
    'missing-permission-check',
    'opencode',
    'fixture/reader',
    { angles: true, compiledCli: join(process.cwd(), 'dist', 'wl.mjs') },
    ({ env, cli }) => {
      env.PATH = `${bin}${delimiter}${env.PATH}`
      env.WL_TEST_RUN_LOG = join(bin, 'turns')
      env.WL_TEST_CLI = cli
      env.OPENCODE_DB = join(bin, 'records.db')
      env.WL_TEST_ANGLES = JSON.stringify({
        security: { findings: [found] },
        tests: { findings: [{ ...found, note: 'No test.' }] },
        'tests/refute': { verdicts: { 1: ['refuted', 'tasks.test.js has one.'] } },
      })
    },
  )
  expect(result).toMatchObject({ findings: [{ ...found, angle: 'security' }], tokens: 24 })
  expect(seededReport('fixture/reader', [result])).toContain(
    '- tests, serious, refuted: tasks.test.js has one. — tasks.js:24 — No test.',
  )
})

it('takes a seeded build through its rounds, and reports each one and what was left', async () => {
  const bin = tempDir()
  writeExecutable(join(bin, 'opencode'), readFileSync('test/fixtures/run/opencode.mjs', 'utf8'))
  const found = { level: 'serious', file: 'titles.js', line: 1, note: 'Three spaces leave two.' }
  const result = await seededReview(
    tempDir(),
    'missing-edge-case',
    'opencode',
    'fixture/reader',
    { minimum: '10', build: 'fixture/builder', compiledCli: join(process.cwd(), 'dist', 'wl.mjs') },
    ({ env, cli }) => {
      env.PATH = `${bin}${delimiter}${env.PATH}`
      env.WL_TEST_RUN_LOG = join(bin, 'turns')
      env.WL_TEST_CLI = cli
      env.OPENCODE_DB = join(bin, 'records.db')
      env.WL_TEST_ANGLES = JSON.stringify({
        correctness: { rounds: [[found], []] },
        'correctness/refute': {
          verdictRounds: [
            ['confirmed', 'It happens.'],
            ['refuted', 'It is gone.'],
          ],
        },
      })
    },
  )
  expect(result).toMatchObject({ finished: true, rounds: [{ passed: false }, { passed: true }] })
  const report = seededReport('fixture/reader', [result])
  expect(report).toContain('Round 1: not passed. correctness 5, security 10')
  expect(report).toContain('- correctness, serious — titles.js:1 — Three spaces leave two.')
  expect(report).toContain('+// correction 1')
})

it('checks a seeded brief, and reports what was caught and what was wrongly doubted', async () => {
  const bin = tempDir()
  writeExecutable(join(bin, 'opencode'), readFileSync('test/fixtures/run/opencode.mjs', 'utf8'))
  const cli = join(process.cwd(), 'dist', 'wl.mjs')
  const doubt = (which: string) =>
    ['discover', 'result', '<slug>', which, 'unsupported'].concat('--note', 'It says less.')
  const checked = await seededBrief(tempDir(), 'opencode', 'fixture/reader', cli, ({ env }) => {
    env.PATH = `${bin}${delimiter}${env.PATH}`
    env.WL_TEST_RUN_LOG = join(bin, 'turns')
    env.OPENCODE_DB = join(bin, 'records.db')
    env.WL_TEST_CHECK = JSON.stringify(['1', '3', 'answer'].map(doubt))
  })
  const report = seededBriefReport('fixture/reader', checked)
  expect(report).toContain('- False findings caught: 3 of 3, 5\n- False alarms: 1\n')
  expect(report).toContain('- Unchecked: 2, 4, 5, 6\n- Answer: unsupported, It says less.')
})
