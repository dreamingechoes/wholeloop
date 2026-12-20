import { chmodSync, copyFileSync, existsSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { expect, it } from 'vitest'
import { standaloneRun } from '../../measure/smoke/autonomy.js'
import { prepareFixture } from '../../measure/smoke/fixture.js'
import type { Step } from '../../measure/smoke/run.js'
import { tempDir } from '../helpers/temp.js'

it('drives the standalone policy scenario through the shared native turns', async () => {
  const bin = tempDir()
  const client = join(bin, 'opencode')
  copyFileSync('test/fixtures/run/opencode.mjs', client)
  chmodSync(client, 0o755)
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
