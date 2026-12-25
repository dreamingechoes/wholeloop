// The smoke that takes a build with a known mistake through its rounds, apart from the other seeded ones.
import { readFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { expect, it } from 'vitest'
import { writeExecutable } from '../../measure/smoke/executable.js'
import { seededReport, seededReview } from '../../measure/smoke/seeded.js'
import { tempDir } from '../helpers/temp.js'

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
      env.WHOLELOOP_TEST_RUN_LOG = join(bin, 'turns')
      env.WHOLELOOP_TEST_CLI = cli
      env.OPENCODE_DB = join(bin, 'records.db')
      env.WHOLELOOP_TEST_ANGLES = JSON.stringify({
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
