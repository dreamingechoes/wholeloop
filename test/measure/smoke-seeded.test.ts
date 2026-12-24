// The smoke with builds and briefs whose mistakes are known, and what its report says of each one.
import { readFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { expect, it } from 'vitest'
import { seededBrief, seededBriefReport } from '../../measure/smoke/brief.js'
import { writeExecutable } from '../../measure/smoke/executable.js'
import { seededReport, seededReview } from '../../measure/smoke/seeded.js'
import { tempDir } from '../helpers/temp.js'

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
