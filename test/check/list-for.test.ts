// Listing what a build's attempt would run runs nothing and spends no attempt (#247).
import { expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { findRun } from '../../src/state/runs.js'
import { readRun } from '../../src/state/store.js'
import { committedBuild, SLUG, SPEC } from '../helpers/flow.js'

const COMMAND = 'node -e "process.exit(0)"'
const spec = SPEC.replace(
  '## Out of scope',
  `- [ ] The script exits cleanly — checked by command \`${COMMAND}\`\n\n## Out of scope`,
)

it('lists the checks and criterion commands without running them', async () => {
  const { repo, store, io } = await committedBuild({ spec })
  expect(await run(['build', 'start', SLUG], io())).toBe(0)
  const id = findRun(store, repo, SLUG)?.id ?? ''
  const before = readRun(store, id)
  const out = io()
  expect(await run(['check', '--list', '--for', SLUG], out)).toBe(0)
  expect(out.stdout.join('\n')).toBe(
    [
      'test: node titles.test.js',
      'Criterion commands:',
      `  ${COMMAND}`,
      `Nothing ran. Run them as one attempt with wl check --for ${SLUG}.`,
    ].join('\n'),
  )
  const json = io()
  expect(await run(['check', '--list', '--for', SLUG, '--json'], json)).toBe(0)
  expect(JSON.parse(json.stdout.join(''))).toMatchObject({
    schema: 'wholeloop/check-list@1',
    slug: SLUG,
    checks: [{ name: 'test', command: 'node titles.test.js' }],
    criteria: [COMMAND],
  })
  expect(readRun(store, id)).toEqual(before)
  expect(findRun(store, repo, SLUG)?.attempts).toBe(0)
})
