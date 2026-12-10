// Codex-specific installation notes and Starlark rule matching. The common lifecycle is conformance.
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { codex } from '../../adapters/codex/adapter.js'
import { run } from '../../src/cli/run.js'
import { memoryIo } from '../helpers/io.js'
import { tempDir, tempRepo } from '../helpers/temp.js'

describe.each(['user', 'project'] as const)('wl install codex --scope %s', (scope) => {
  it('prints the sandbox settings while leaving the configuration to the person', async () => {
    const home = tempDir()
    const repo = tempRepo()
    const config = tempDir()
    const store = tempDir()
    const io = () => memoryIo(repo, { HOME: home, CODEX_HOME: config, WHOLELOOP_HOME: store })
    const args = ['install', 'codex', '--scope', scope]
    const installed = io()
    expect(await run(args, installed)).toBe(0)
    expect(installed.stdout.join('\n').split('\n').slice(-7)).toEqual([
      'Codex sandbox: approve individual requests or use a workspace permission profile.',
      '  Set features.network_proxy = true in config and network.enabled = true in the profile.',
      '  Worktree setup (for example, npm ci): allow the package registry host in network.domains.',
      '  Checks that start a server: use network.allow_local_binding = true and allow only the loopback host in network.domains.',
      '  wl learn against a live site: allow only that site’s host in network.domains.',
      '  wl pr and wl release: allow only the GitHub API and HTTPS origin hosts in network.domains.',
      '  See adapters/codex/README.md for the settings and their scope.',
    ])
    expect(existsSync(join(config, 'config.toml'))).toBe(false)
    expect(existsSync(join(repo, '.codex', 'config.toml'))).toBe(false)
  })
})

it.each([
  ["prefix_rule(\n decision = 'allow',\n pattern = ['wl'],\n)", true],
  ['# prefix_rule(pattern = ["wl"], decision = "allow")', false],
  ['prefix_rule(pattern = ["wl", "plan"], decision = "allow")', false],
  ['prefix_rule(pattern = ["wl"], decision = "prompt")', false],
])('checks the exact client rule %s', (rule, expected) => {
  expect(codex.hasRule(rule)).toBe(expected)
})
