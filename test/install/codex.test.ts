// The same installer owns skills in both scopes. A client rule stays in the person's file (#192).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { codex } from '../../adapters/codex/adapter.js'
import { run } from '../../src/cli/run.js'
import { SKILLS } from '../../src/install/skills.js'
import { memoryIo } from '../helpers/io.js'
import { tempDir, tempRepo } from '../helpers/temp.js'

describe.each(['user', 'project'] as const)('wl install codex --scope %s', (scope) => {
  it('installs, upgrades and removes the same skills without changing settings', async () => {
    const home = tempDir()
    const repo = tempRepo()
    const config = tempDir()
    const store = tempDir()
    const io = () => memoryIo(repo, { HOME: home, CODEX_HOME: config, WHOLELOOP_HOME: store })
    const skills = join(scope === 'user' ? home : repo, '.agents', 'skills')
    const settings = join(
      scope === 'user' ? config : join(repo, '.codex'),
      'rules',
      'default.rules',
    )
    const args = ['install', 'codex', '--scope', scope]
    const installed = io()
    expect(await run(args, installed)).toBe(0)
    expect(installed.stdout.join('\n')).toContain(codex.ruleSnippet)
    expect(installed.stdout.join('\n').split('\n').slice(-7)).toEqual([
      'Codex sandbox: approve individual requests or use a workspace permission profile.',
      '  Set features.network_proxy = true in config and network.enabled = true in the profile.',
      '  Worktree setup (for example, npm ci): allow the package registry host in network.domains.',
      '  Checks that start a server: use network.allow_local_binding = true and allow only the loopback host in network.domains.',
      '  wl learn against a live site: allow only that site’s host in network.domains.',
      '  wl pr and wl release: allow only the GitHub API and HTTPS origin hosts in network.domains.',
      '  See adapters/codex/README.md for the settings and their scope.',
    ])
    expect(existsSync(settings)).toBe(false)
    expect(existsSync(join(config, 'config.toml'))).toBe(false)
    expect(existsSync(join(repo, '.codex', 'config.toml'))).toBe(false)
    for (const [name, files] of Object.entries(SKILLS))
      for (const [file, content] of Object.entries(files))
        expect(readFileSync(join(skills, name, file), 'utf8')).toBe(content)

    mkdirSync(dirname(settings), { recursive: true })
    writeFileSync(settings, `${codex.ruleSnippet}\n`)
    const manifest = join(skills, '.wholeloop-install.json')
    const prior = JSON.parse(readFileSync(manifest, 'utf8'))
    writeFileSync(manifest, JSON.stringify({ ...prior, version: '0.0.1' }))
    const upgrade = io()
    expect(await run(args, upgrade)).toBe(0)
    expect(upgrade.stdout.join('\n')).toContain(
      `The rule that lets them run wl is already in ${settings}.`,
    )
    expect(JSON.parse(readFileSync(manifest, 'utf8')).version).toBe(prior.version)
    const repeat = io()
    expect(await run(args, repeat)).toBe(0)
    expect(repeat.stdout.join('\n')).toContain('Already installed')

    const edited = join(skills, 'wl-plan', 'SKILL.md')
    writeFileSync(edited, 'My own plan skill.\n')
    expect(await run(['uninstall', 'codex', '--scope', scope], io())).toBe(0)
    expect(readFileSync(edited, 'utf8')).toBe('My own plan skill.\n')
    expect(existsSync(join(skills, 'wl-build', 'SKILL.md'))).toBe(false)
    expect(readFileSync(settings, 'utf8')).toBe(`${codex.ruleSnippet}\n`)
  })
})

it.each([
  [codex.ruleSnippet, true],
  ["prefix_rule(\n decision = 'allow',\n pattern = ['wl'],\n)", true],
  ['# prefix_rule(pattern = ["wl"], decision = "allow")', false],
  ['prefix_rule(pattern = ["wl", "plan"], decision = "allow")', false],
  ['prefix_rule(pattern = ["wl"], decision = "prompt")', false],
  ['not a rule', false],
])('checks the exact client rule %s', (rule, expected) => {
  expect(codex.hasRule(rule)).toBe(expected)
})
