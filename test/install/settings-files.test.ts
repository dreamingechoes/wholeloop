// The preferred file is where an absent rule goes. Local alternatives can already hold it.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { expect, it } from 'vitest'
import { claude } from '../../adapters/claude/adapter.js'
import { codex } from '../../adapters/codex/adapter.js'
import { opencode } from '../../adapters/opencode/adapter.js'
import { run } from '../../src/cli/run.js'
import { adapterFixture } from '../helpers/adapter-fixture.js'
import { memoryIo } from '../helpers/io.js'

it.each([
  [claude, 'project', 'settings.json'],
  [codex, 'user', 'team.rules'],
  [codex, 'project', 'local.rules'],
  [opencode, 'user', 'opencode.jsonc'],
  [opencode, 'project', 'opencode.jsonc'],
  [opencode, 'project', '.opencode/opencode.json'],
  [opencode, 'project', '.opencode/opencode.jsonc'],
] as const)('uses the %s %s alternative %s in install and doctor', async (adapter, scope, name) => {
  const f = adapterFixture(adapter, false)
  const { settings } = f.paths(scope)
  const alternate = join(dirname(settings), name)
  const install = ['install', adapter.id, '--scope', scope]
  const first = f.io()
  expect(await run(install, first)).toBe(0)
  expect(first.stdout.join('\n')).toContain(`${settings}:`)
  mkdirSync(dirname(settings), { recursive: true })
  writeFileSync(settings, f.withoutRule)
  mkdirSync(dirname(alternate), { recursive: true })
  writeFileSync(alternate, f.withRule)
  const repeated = f.io()
  expect(await run(install, repeated)).toBe(0)
  expect(repeated.stdout.join('\n')).toContain(`already in ${alternate}`)
  const json = f.io()
  expect(await run([...install, '--json'], json)).toBe(0)
  expect(JSON.parse(json.stdout.join(''))).toMatchObject({ settings, ruleFile: alternate })
  const doctor = f.io()
  expect(await run(['doctor', adapter.id], doctor)).toBe(0)
  expect(doctor.stdout.join('\n')).toContain(alternate)
  expect(readFileSync(alternate, 'utf8')).toBe(f.withRule)
  expect(readFileSync(settings, 'utf8')).toBe(f.withoutRule)
})

it('checks a relative OpenCode custom file and a nested project settings file', async () => {
  const f = adapterFixture(opencode, false)
  const cwd = join(f.root, 'nested')
  const custom = join(cwd, 'custom.jsonc')
  const project = join(cwd, '.opencode', 'opencode.jsonc')
  const io = () => memoryIo(cwd, { ...f.env, OPENCODE_CONFIG: 'custom.jsonc' })
  mkdirSync(dirname(project), { recursive: true })
  const install = io()
  expect(await run(['install', opencode.id], install)).toBe(0)
  expect(install.stdout.join('\n')).toContain(`${custom}:`)
  expect(await run(['install', opencode.id, '--scope', 'project'], io())).toBe(0)
  writeFileSync(custom, f.withRule)
  writeFileSync(project, f.withRule)
  const doctor = io()
  expect(await run(['doctor', opencode.id], doctor)).toBe(0)
  expect(doctor.stdout.join('\n')).toContain(custom)
  expect(doctor.stdout.join('\n')).toContain(project)
})
