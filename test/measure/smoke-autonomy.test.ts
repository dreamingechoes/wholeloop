// The standalone run of the smoke, and the folder where it installs the skills.
import { existsSync, readFileSync, realpathSync, symlinkSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { expect, it } from 'vitest'
import { standaloneRun } from '../../measure/smoke/autonomy.js'
import { writeExecutable } from '../../measure/smoke/executable.js'
import { prepareFixture } from '../../measure/smoke/fixture.js'
import type { Step } from '../../measure/smoke/run.js'
import { tempDir } from '../helpers/temp.js'

it('drives the standalone policy scenario through the shared native turns', async () => {
  const bin = tempDir()
  writeExecutable(join(bin, 'opencode'), readFileSync('test/fixtures/run/opencode.mjs', 'utf8'))
  const fixture = prepareFixture(process.cwd(), tempDir(), 'opencode')
  fixture.env.PATH = `${bin}${delimiter}${fixture.env.PATH}`
  fixture.env.WHOLELOOP_TEST_RUN_LOG = join(bin, 'turns')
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
  const guide = join(skill, 'wl-plan', 'references', 'app-criteria.md')
  expect(guide).toBe(realpathSync(guide))
  expect(readFileSync(guide, 'utf8')).toContain('checked by app command')
  const config = JSON.parse(readFileSync(fixture.env.OPENCODE_CONFIG ?? '', 'utf8'))
  expect(
    config.permissions.filter(({ action }: { action: string }) => action === 'external_directory'),
  ).toEqual([
    { action: 'external_directory', resource: '*', effect: 'deny' },
    { action: 'external_directory', resource: join(skill, '*'), effect: 'allow' },
    { action: 'external_directory', resource: join(real, 'projects', '*'), effect: 'allow' },
  ])
})
