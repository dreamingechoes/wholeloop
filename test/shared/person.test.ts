// A decision is the person's only from a place where they can have made it, and that is decided once
// (#704). Before, a session that wl did not find was taken for the person at their terminal.
import { spawnSync } from 'node:child_process'
import { globSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { expect, it } from 'vitest'
import { ADAPTERS } from '../../adapters/index.js'
import { run } from '../../src/cli/run.js'
import { whereFrom } from '../../src/person/place.js'
import { storedPolicy } from '../../src/policy/policy.js'
import { HEADLESS } from '../../src/shared/headless.js'
import { findRun } from '../../src/state/runs.js'
import { readRun } from '../../src/state/store.js'
import { specPath } from '../../src/workspace/paths.js'
import { casesIn, elsewhere, refusedElsewhere, startedBy } from '../helpers/elsewhere.js'
import { SLUG, SPEC } from '../helpers/flow.js'
import { isolatedClientEnv, memoryIo } from '../helpers/io.js'
import { tempDir, tempRepo } from '../helpers/temp.js'
import { inTerminal } from '../helpers/terminal.js'

const GRANT = ['policy', 'grant', '--without-walls', '--until', 'draft', '--points', 'spec,result']

function project() {
  const repo = tempRepo({ 'README.md': 'Titles.\n' })
  const env = { ...isolatedClientEnv(), WHOLELOOP_HOME: tempDir() }
  const io = (more: NodeJS.ProcessEnv = {}) => memoryIo(repo, { ...env, ...more })
  return { repo, env, io, stored: () => storedPolicy(env.WHOLELOOP_HOME, repo) }
}

const DECIDES =
  /\b(?:requireReply|requireHeard|personDecides|requirePerson|ownTerminal|requirePlace)\(/g
/** Where the rule itself is, and what only passes it on. */
const RULE = [
  'person/heard',
  'person/place',
  'run/guard',
  'policy/decision',
  'policy/shown',
  'setup/alone',
]

it('has a case from every place for each decision of the person', () => {
  const decisions = globSync('src/**/*.ts').flatMap((file) => {
    const name = file.slice('src/'.length, -'.ts'.length)
    if (RULE.includes(name)) return []
    const text = readFileSync(file, 'utf8').replace(/^export .*\($/gm, '')
    return [...text.matchAll(DECIDES)].map((_, index) => `${name} ${index + 1}`)
  })
  expect(decisions.length).toBeGreaterThan(25)
  expect(
    [...casesIn(globSync('test/**/*.ts'))].filter((name) => /^[\w/-]+ \d+$/.test(name)).sort(),
  ).toEqual(decisions.sort())
})

it('says in one place what a missing session means', () => {
  const others = globSync('src/**/*.ts').filter(
    (file) =>
      /ancestorNames|clientAbove/.test(readFileSync(file, 'utf8')) &&
      !['src/person/place.ts', 'src/shared/ancestry.ts', 'src/agent/session.ts'].includes(file),
  )
  expect(others).toEqual([])
})

it.each(Object.values(ADAPTERS).flatMap(({ processNames }) => processNames))(
  'takes nothing for the person when %s started it and its session is hidden',
  async (name) => {
    const f = project()
    const io = f.io(startedBy(name, f.env))
    expect(whereFrom(io)).toEqual({ is: 'client', program: name })
    expect(await run(GRANT, io)).toBe(3)
    expect(f.stored()).toBeNull()
  },
)

it('grants nothing to a program that the person named, also with the short name of Linux', async () => {
  const f = project()
  expect(await run(['config', 'set', 'agent-programs', 'my-own-assistant,other'], f.io())).toBe(0)
  for (const name of ['my-own-assistant', 'my-own-assistan']) {
    const io = f.io(startedBy(name, f.env))
    expect(await run(GRANT, io)).toBe(3)
    expect(io.stderr.join('\n')).toBe(
      `${name} started this command and wl cannot read its session, so nothing was granted.\nNext: run it in your own terminal, or answer in the session of your client.`,
    )
    // It cannot take itself off the list either, and it can add another one.
    expect(await run(['config', 'set', 'agent-programs', 'other'], io)).toBe(3)
    expect(await run(['config', 'set', 'agent-programs', 'none'], io)).toBe(3)
  }
  expect(f.stored()).toBeNull()
  await refusedElsewhere(
    'check/config-command 1',
    ['config', 'set', 'agent-programs', 'none'],
    f.io(),
  )
  expect(await run(['config', 'set', 'agent-programs', 'none', '--shared'], f.io())).toBe(2)
  expect(await run(['config', 'set', 'agent-programs', 'none'], f.io())).toBe(0)
  expect(await run(GRANT, f.io(startedBy('other', f.env)))).toBe(0)
})

it.each([
  ['an empty answer', ''],
  ['a no', 'n'],
  ['the end of the input', null],
])('gives nothing after %s, and shows what it would give', async (_, answer) => {
  const f = project()
  const ask = (args: string[], given: string | null) => {
    const asked: string[] = []
    const io = f.io()
    io.confirm = async (question) => {
      asked.push(question)
      return given
    }
    return run(args, io).then((code) => ({ code, asked, out: io.stdout.join('\n') }))
  }
  const no = await ask(GRANT, answer)
  expect([no.code, no.asked, f.stored()]).toEqual([3, ['Grant it? [y/N] '], null])
  expect(no.out).toContain('It ends at draft after your wl policy review, on ')
  expect((await ask(GRANT, 'y')).code).toBe(0)
  const until = f.stored()?.expiresAt
  const extend = await ask(['policy', 'extend', '--expires', '20'], answer)
  expect([extend.code, extend.asked, f.stored()?.expiresAt]).toEqual([
    ...[3, ['Extend it? [y/N] ']],
    until,
  ])
  await refusedElsewhere('policy/command 1', ['policy', 'extend', '--expires', '20'], f.io())
  expect((await ask(['policy', 'extend', '--expires', '20'], 'yes')).code).toBe(0)
  expect(f.stored()?.expiresAt).not.toBe(until)
})

it('asks also when the answer is an object, and keeps the question out of it', async () => {
  const f = project()
  const io = f.io()
  expect(await run([...GRANT, '--json'], io)).toBe(0)
  expect(JSON.parse(io.stdout.join('\n')).schema).toBe('wholeloop/policy@1')
  expect(io.stderr.join('\n')).toContain('It ends at draft')
})

it('asks in a real terminal, also when the answer goes to a file, and not without one', async () => {
  const f = project()
  const out = join(tempDir(), 'policy.json')
  const wl = `"${process.execPath}" "${resolve('dist/wl.mjs')}" ${GRANT.join(' ')} --json > "${out}"`
  const env = { ...f.env, ...startedBy('login', f.env) }
  const nobody = spawnSync('sh', ['-c', `${wl} < /dev/null`], {
    cwd: f.repo,
    env,
    encoding: 'utf8',
  })
  expect(nobody.status, nobody.stderr).toBe(3)
  expect(JSON.parse(readFileSync(out, 'utf8')).message).toBe(
    'Nobody could be asked here, so nothing was granted.',
  )
  expect(f.stored()).toBeNull()
  const there = { cwd: f.repo, env, columns: 100 }
  const no = await inTerminal(wl, { ...there, types: [['Grant it? [y/N] ', '\n']] })
  expect([no.code, f.stored()], no.output).toEqual([3, null])
  const yes = await inTerminal(wl, { ...there, types: [['Grant it? [y/N] ', 'y\n']] })
  expect(yes.code, yes.output).toBe(0)
  expect(yes.output).toContain('It ends at draft')
  expect(JSON.parse(readFileSync(out, 'utf8')).schema).toBe('wholeloop/policy@1')
  expect(f.stored()).toMatchObject({ until: 'draft' })
})

it('lets anybody take a policy away and stop the factory', async () => {
  const f = project()
  for (const [place] of elsewhere(f.io())) {
    expect(await run(GRANT, f.io())).toBe(0)
    const there = elsewhere(f.io()).find(([name]) => name === place)?.[1] ?? f.io()
    expect(await run(['policy', 'revoke'], there), place).toBe(0)
    expect(f.stored()?.revoked, place).toBe(true)
    expect(await run(['factory', 'stop'], there), place).toBe(0)
  }
})

it('asks nobody for what the settings leave to the agent', async () => {
  const f = project()
  expect(await run(['config', 'set', 'approvals', 'none'], f.io())).toBe(0)
  expect(await run(['config', 'add-check', 'test', 'true'], f.io())).toBe(0)
  for (const [index, [place, there]] of elsewhere(f.io()).entries()) {
    const slug = `titles-${index}`
    const start = ['plan', 'start', slug, '--type', 'fix', 'Collapse spaces']
    const started = f.io()
    expect(await run(start, started), started.stderr.join('\n')).toBe(0)
    writeFileSync(specPath(f.repo, slug), SPEC.replaceAll(SLUG, slug))
    const code = await run(['plan', 'approve', slug], there)
    expect(code, `${place}: ${there.stderr.join('\n')}`).toBe(0)
    const id = findRun(f.env.WHOLELOOP_HOME, f.repo, slug)?.id ?? ''
    const approved = readRun(f.env.WHOLELOOP_HOME, id).at(-1)
    expect(approved, place).toMatchObject({ type: 'plan.approved', by: 'agent' })
    expect(approved, place).not.toHaveProperty('heard')
  }
})

it('leaves a turn of wl to its policy, whatever started it', () => {
  const f = project()
  const turn = { ...f.io({ [HEADLESS]: 'run-1' }) }
  expect(whereFrom(turn)).toEqual({ is: 'nowhere' })
})

it('gives and extends no policy for a turn of wl, also when something says yes', async () => {
  const f = project()
  const asked = async (args: string[], turn: boolean) => {
    const io = f.io(turn ? { [HEADLESS]: 'run-1' } : {})
    io.confirm = async () => 'y'
    return run(args, io)
  }
  expect(await asked(GRANT, true)).toBe(3)
  expect(f.stored()).toBeNull()
  expect(await asked(GRANT, false)).toBe(0)
  const until = f.stored()?.expiresAt
  expect(await asked(['policy', 'extend', '--expires', '20'], true)).toBe(3)
  expect(f.stored()?.expiresAt).toBe(until)
})

it.each([
  ['your own terminal', 'yours, because this is your own terminal.', { from: 'terminal' }],
  [
    'a client that hides its session',
    'refused. claude started this command and wl cannot read its session. To decide, run it in your own terminal, or answer in the session of your client.',
    { from: 'client', program: 'claude' },
  ],
  [
    'nowhere',
    'refused. Nobody could be asked here. To decide, run it in your own terminal, or answer in the session of your client.',
    { from: 'nowhere' },
  ],
  [
    'a session without an answer',
    'yours once you answer in this session of claude.',
    { from: 'session' },
  ],
])('says in wl doctor whose a decision is from %s', async (place, line, decisions) => {
  const f = project()
  const there = () => elsewhere(f.io()).find(([name]) => name === place)?.[1] ?? f.io()
  const [plain, all, json] = [there(), there(), there()]
  await run(['doctor'], plain)
  await run(['doctor', '--all'], all)
  await run(['doctor', '--json'], json)
  expect(plain.stdout.join('\n')).toMatch(/^ {2}[✓·] decisions /m)
  expect(plain.stdout.join('\n')).toContain(line)
  expect(all.stdout.join('\n')).toContain(`Decisions from here: ${line}`)
  expect(JSON.parse(json.stdout.join('\n')).decisions).toEqual(decisions)
})

it('refuses when two sessions are named and nothing says which one asks', () => {
  const f = project()
  const io = f.io({ CLAUDE_CODE_SESSION_ID: 'one', CODEX_THREAD_ID: 'two' })
  expect(whereFrom(io)).toEqual({ is: 'client', program: 'a client' })
})

it('takes a flow only from the person before any policy lookup or new record', async () => {
  const f = project()
  for (const flow of ['light', 'full']) {
    await refusedElsewhere(
      'run/command 2',
      ['run', '--idea', 'Trim titles', '--type', 'fix', '--flow', flow, '--json'],
      f.io(),
    )
    await refusedElsewhere('run/command 2', ['run', SLUG, '--flow', flow], f.io())
  }
  expect(findRun(f.env.WHOLELOOP_HOME, f.repo, SLUG)).toBeNull()
  expect(f.stored()).toBeNull()
})
