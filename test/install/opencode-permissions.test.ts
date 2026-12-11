// OpenCode allows every shell command unless told otherwise, so install and doctor speak to
// both rules, and to the service that keeps an old configuration (#246).
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { opencode } from '../../adapters/opencode/adapter.js'
import { otherShellEffect } from '../../adapters/opencode/rules.js'
import { run } from '../../src/cli/run.js'
import { adapterFixture } from '../helpers/adapter-fixture.js'

const ASK = '{"action":"shell","resource":"*","effect":"ask"}'
const WL = '{"action":"shell","resource":"wl *","effect":"allow"}'
const list = (...rules: string[]) => `{ "permissions": [${rules.join(', ')}] }`

describe('wl install opencode', () => {
  it('prints the ask rule before the wl rule, and why both are needed', async () => {
    const f = adapterFixture(opencode, false)
    const out = f.io()
    expect(await run(['install', 'opencode'], out)).toBe(0)
    const text = out.stdout.join('\n')
    expect(text).toContain(`{ "permissions": [${ASK}, ${WL}] }`)
    expect(text).toContain(
      'OpenCode runs every shell command without asking unless a rule says otherwise',
    )
  })
})

describe('otherShellEffect', () => {
  it.each([
    ['only the wl rule', list(WL), null],
    ['ask then wl', list(ASK, WL), 'ask'],
    [
      'a later allow for everything',
      list(ASK, WL, '{"action":"shell","resource":"*","effect":"allow"}'),
      'allow',
    ],
    ['deny', list('{"action":"*","resource":"*","effect":"deny"}'), 'deny'],
    ['the older bash map', '{ "permission": { "bash": { "*": "ask", "wl *": "allow" } } }', 'ask'],
    ['JSONC with comments', `{\n  // ask first\n  "permissions": [${ASK}, ${WL},],\n}`, 'ask'],
    ['an invalid file', '{ "permissions": [', null],
  ])('reads %s', (_name, text, effect) => {
    expect(otherShellEffect(text)).toBe(effect)
  })
})

describe('wl doctor opencode', () => {
  async function doctor(user: string | null, project: string | null = null) {
    const f = adapterFixture(opencode, false)
    expect(await run(['install', 'opencode'], f.io())).toBe(0)
    const files = [
      [f.paths('user').settings, user],
      [f.paths('project').settings, project],
    ] as const
    for (const [file, text] of files)
      if (text !== null) {
        mkdirSync(dirname(file), { recursive: true })
        writeFileSync(file, text)
      }
    const out = f.io()
    const code = await run(['doctor', 'opencode', '--json'], out)
    const findings: { name: string; ok: boolean; detail: string }[] = JSON.parse(
      out.stdout.join(''),
    ).findings
    return { code, f, find: (name: string) => findings.find((finding) => finding.name === name) }
  }

  it('reports other shell commands asking, with the file that says so', async () => {
    const { code, f, find } = await doctor(list(ASK, WL))
    expect(code).toBe(0)
    expect(find('other shell commands')).toEqual({
      name: 'other shell commands',
      ok: true,
      detail: `ask (${f.paths('user').settings})`,
    })
  })

  it('flags other shell commands running without asking, with the rule to add', async () => {
    const { code, f, find } = await doctor(list(WL))
    expect(code).toBe(1)
    expect(find('other shell commands')).toEqual({
      name: 'other shell commands',
      ok: false,
      detail: `run without asking; add ${ASK} before the wl rule in ${f.paths('user').settings}`,
    })
  })

  it('lets a project file override the user file', async () => {
    const { f, find } = await doctor(
      list(ASK, WL),
      list('{"action":"shell","resource":"*","effect":"allow"}', WL),
    )
    expect(find('other shell commands')).toMatchObject({ ok: false })
    const back = await doctor(list(WL), list(ASK, WL))
    expect(back.find('other shell commands')).toEqual({
      name: 'other shell commands',
      ok: true,
      detail: `ask (${back.f.paths('project').settings})`,
    })
    expect(f.paths('project').settings).toBe(join(f.root, 'opencode.json'))
  })

  it('explains the background service and how to apply a change', async () => {
    const { find } = await doctor(list(ASK, WL))
    expect(find('background service')).toEqual({
      name: 'background service',
      ok: true,
      detail:
        'A running OpenCode service keeps the configuration it read at start. After changing permissions, restart it, or run opencode run --standalone.',
    })
  })
})
