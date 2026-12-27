// A metric that a tool reads, in each client (#604). When the client does not have the tool, the person
// hears it before they agree a goal or a spec, and not on the day of the reading.
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { specPath } from '../../src/workspace/paths.js'
import { SLUG, SPEC } from '../helpers/flow.js'
import { tempDir } from '../helpers/temp.js'
import { GOAL, writtenGoal } from './fixture.js'

const TOOL = 'analytics.read_share'
const CLIENTS = {
  claude: (home: string) => ({
    env: { CLAUDE_CONFIG_DIR: home, CLAUDE_CODE_SESSION_ID: 'talk' },
    settings: join(home, '.claude.json'),
    text: (name: string) => JSON.stringify({ mcpServers: { [name]: {} } }),
  }),
  codex: (home: string) => ({
    env: { CODEX_HOME: home, CODEX_THREAD_ID: 'talk' },
    settings: join(home, 'config.toml'),
    text: (name: string) => `[mcp_servers.${name}]\ncommand = "node"\n`,
  }),
  opencode: (home: string) => ({
    env: { OPENCODE_CONFIG_DIR: home, OPENCODE_SESSION_ID: 'talk' },
    settings: join(home, 'opencode.json'),
    text: (name: string) =>
      JSON.stringify({ mcp: { [name]: { type: 'local', command: ['node'] } } }),
  }),
}

describe.each(Object.entries(CLIENTS))('%s', (_client, client) => {
  async function project(server?: string) {
    const home = tempDir()
    const { env, settings, text } = client(home)
    const found = await writtenGoal(
      { read: 'Read: after each release', guardrails: 'None' },
      { 'package.json': '{"scripts":{"test":"node --test"}}' },
    )
    const { code, err } = await found.bind(
      'page-weight',
      'tool',
      TOOL,
      '--args',
      '{}',
      '--value',
      '$.share',
    )
    if (code) throw new Error(err)
    Object.assign(found.env, { HOME: home }, env)
    if (server) {
      mkdirSync(dirname(settings), { recursive: true })
      writeFileSync(settings, text(server))
    }
    return found
  }
  const missing = `page-weight is read by the tool ${TOOL}: `

  it('names the tool that is not connected before a goal is agreed', async () => {
    const { invoke } = await project('another')
    const { out, err } = await invoke('goal', 'check', GOAL)
    expect(`${out}\n${err}`).toContain(missing)
    expect(`${out}\n${err}`).toContain('Connect it, or bind metric.page-weight to something else.')
  })

  it('says nothing about one that is there', async () => {
    const { invoke } = await project('analytics')
    const { out, err } = await invoke('goal', 'check', GOAL)
    expect(`${out}\n${err}`).not.toContain(missing)
    expect(`${out}\n${err}`).toContain('read_share')
  })

  it('gives the same warning before a spec is approved', async () => {
    const spec = `${SPEC}\n## Success\n- [ ] It weighs less — checked by metric "page-weight" at most 200\n`
    for (const [server, warned] of [
      ['another', true],
      ['analytics', false],
    ] as const) {
      const { invoke, json, repo } = await project(server)
      await invoke('plan', 'start', SLUG, 'Trim titles')
      writeFileSync(specPath(repo, SLUG), spec)
      const { code, out } = await invoke('plan', 'check', SLUG)
      expect(code).toBe(0)
      expect(out.includes(missing), server).toBe(warned)
      const { approve } = await json('plan', 'check', SLUG)
      expect(approve.unconnected?.length ?? 0).toBe(warned ? 1 : 0)
    }
  })
})
