// Real Git trees and shell assertions leave all counting and execution to the runner.
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { expect } from 'vitest'
import { writeExecutable } from '../../measure/smoke/executable.js'
import type { QaReport } from '../../src/contracts/qa.js'
import { git } from '../../src/shared/git.js'
import { BRANCH, branch, requestOn } from './angles-fixture.js'

export const criterion = 'Collapse the spaces.'
export const ok = {
  part: 1,
  status: 'met',
  evidence: 'titles.sh:1 handles a pair.',
  example: 'Three spaces.',
}
export const failure = {
  ...ok,
  status: 'not met',
  location: 'titles.sh:1',
  command: 'sh titles.sh | grep -qx fixed',
}
export const replies = {
  split: { criteria: [{ id: 1, parts: [criterion] }] },
  reader: { answers: [ok] },
  tests: { tests: [{ file: 'test.sh', mistake: 'none', evidence: 'Line 1 ignores the result.' }] },
  judge: { scope: 'only', reason: 'Only spaces are required.' },
}
/** Give the outside request only its checklist. Replies cannot replace the actual command runner. */
export async function project(
  client = 'opencode',
  readers = 3,
  options: {
    criteria?: string[]
    titleScript?: string
    parallel?: number
    setup?: string
    env?: NodeJS.ProcessEnv
  } = {},
) {
  const f = await branch()
  git(f.root, ['switch', '-q', BRANCH])
  writeFileSync(join(f.root, 'titles.sh'), options.titleScript ?? 'echo broken\n')
  writeFileSync(join(f.root, 'test.sh'), 'true\n')
  if (options.setup) {
    const path = join(f.root, '.wholeloop', 'config.json')
    writeFileSync(
      path,
      JSON.stringify({ ...JSON.parse(readFileSync(path, 'utf8')), setup: options.setup }),
    )
    git(f.root, ['add', '-f', '.wholeloop/config.json'])
  }
  git(f.root, ['add', 'titles.sh', 'test.sh'])
  git(f.root, ['commit', '-qm', 'fix: collapse spaces'])
  git(f.root, ['switch', '-q', '-'])
  const pull = await requestOn(f, 'github')
  if (client === 'codex')
    writeExecutable(
      join(dirname(f.log), client),
      readFileSync('test/fixtures/run/opencode.mjs', 'utf8'),
    )
  const view = JSON.parse(pull.env.FAKE_GH_VIEW ?? '{}')
  const config = join(f.root, '.wholeloop', 'config.json')
  const settings = JSON.parse(readFileSync(config, 'utf8'))
  writeFileSync(
    config,
    JSON.stringify({
      ...settings,
      'qa-client': client,
      'qa-readers': readers,
      'review-parallel': options.parallel ?? 4,
      'qa-model': 'fixture/reader',
      'test-paths': 'test.sh',
    }),
  )
  const criteria = options.criteria ?? [criterion]
  const run = async (cases: Record<string, unknown>, each = false) => {
    const answer = await f.invoke(['qa', 'run', '7', ...(each ? ['--each'] : [])], {
      FAKE_GH_VIEW: JSON.stringify({
        ...view,
        body: ['## Acceptance criteria', ...criteria.map((text) => '- [ ] ' + text)].join('\n'),
      }),
      ...options.env,
      WHOLELOOP_TEST_QA: JSON.stringify({ ...replies, ...cases }),
      UNRELATED_TOKEN: 'never-forward-this',
    })
    expect(
      answer.result.report,
      answer.err + JSON.stringify(answer.result).slice(0, 350),
    ).toBeDefined()
    return answer.result.report as QaReport
  }
  return { f, run, view }
}
