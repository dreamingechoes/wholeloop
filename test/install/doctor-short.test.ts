// wl doctor answers first whether something is in the way (#487), from the same findings as before.
import { chmodSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { expect, it } from 'vitest'
import { ADAPTERS } from '../../adapters/index.js'
import { LOGIN, writeExecutable } from '../../measure/smoke/executable.js'
import { run } from '../../src/cli/run.js'
import { type Checked, shortLines } from '../../src/doctor/lines.js'
import { memoryIo } from '../helpers/io.js'
import { FILES, readyTools, withOrigin } from '../helpers/own-folder.js'
import { tempDir, tempRepo } from '../helpers/temp.js'

const client = 'claude'

/** A person with one client, for whom nothing is missing. */
async function healthy(files: Record<string, string> = FILES) {
  const home = tempDir('wl-home-')
  const repo = tempRepo(files)
  withOrigin(repo)
  const bin = tempDir('wl-bin-')
  readyTools(bin, [client])
  writeExecutable(join(bin, 'ps'), LOGIN)
  writeFileSync(join(bin, 'wl'), '#!/bin/sh\n')
  chmodSync(join(bin, 'wl'), 0o755)
  const env = {
    HOME: home,
    WHOLELOOP_HOME: join(home, 'store'),
    WHOLELOOP_WORKSPACE: 'user',
    WHOLELOOP_PROJECTS: join(home, 'projects'),
    PATH: `${bin}${delimiter}/usr/bin:/bin`,
  }
  const wl = async (args: string[], extra: NodeJS.ProcessEnv = {}) => {
    const io = memoryIo(repo, { ...env, ...extra })
    const code = await run(args, io)
    return { code, out: io.stdout.join('\n'), err: io.stderr.join('\n') }
  }
  await wl(['install', client])
  const settings = join(home, '.claude', 'settings.json')
  const allowed = JSON.parse(readFileSync(settings, 'utf8'))
  allowed.permissions = { ...allowed.permissions, allow: ['Bash(wl:*)'] }
  writeFileSync(settings, JSON.stringify(allowed))
  return { home, repo, bin, settings, wl }
}
type Machine = Awaited<ReturnType<typeof healthy>>

it('says in a few lines that nothing is in the way', async () => {
  const { wl } = await healthy()
  const { code, out } = await wl(['doctor'])
  expect(code, out).toBe(0)
  expect(out.split('\n').length).toBeLessThanOrEqual(13)
  expect(out).toMatch(/^In the way\n {2}Nothing\.\n\nReady\n {2}✓ wl /)
  expect(out).toMatch(/✓ clients +claude: skills, rule and folder\n/)
  expect(out).toMatch(/✓ store +~\/store\n/)
  expect(out).toMatch(/✓ headless +claude for the plan and the build\n/)
  // A client that nobody uses here is not worth a line.
  for (const id of Object.keys(ADAPTERS)) if (id !== client) expect(out).not.toContain(id)
  expect(out).toContain('wl doctor --all shows every check.')
})

it('says when wl comes from a clone, which is no problem', async () => {
  const { bin, home, wl } = await healthy()
  const clone = join(home, 'clone')
  mkdirSync(join(clone, 'dist'), { recursive: true })
  writeFileSync(join(clone, 'package.json'), '{}')
  writeFileSync(join(clone, 'dist', 'wl.mjs'), '#!/bin/sh\n', { mode: 0o755 })
  rmSync(join(bin, 'wl'))
  symlinkSync(join(clone, 'dist', 'wl.mjs'), join(bin, 'wl'))
  // The files of a package are in the same places, without the repository.
  expect((await wl(['doctor'])).out).not.toContain('clone')
  mkdirSync(join(clone, '.git'))
  const { code, out } = await wl(['doctor'])
  expect(code, out).toBe(0)
  expect(out).toMatch(/Worth a look\n(?: {2}· .*\n)* {2}· wl .*each build there changes it/)
  expect((await wl(['doctor', '--json'])).out).toContain('is linked to the clone in')
})

it.each<[string, string, (machine: Machine) => unknown, NodeJS.ProcessEnv?, object?]>([
  ['wl is not on PATH', 'wl', ({ bin }) => rmSync(join(bin, 'wl'))],
  ['no skills', 'skills', ({ wl }) => wl(['uninstall', client])],
  [
    'a skill file is gone',
    'claude user',
    ({ home }) => rmSync(join(home, '.claude', 'skills', 'wl-plan', 'SKILL.md')),
  ],
  ['no rule', 'claude user rule', ({ settings }) => writeFileSync(settings, '{}')],
  ['no access to the folder', 'claude folder', ({ settings }) => writeFileSync(settings, '{}')],
  [
    'the store cannot be written',
    'store',
    ({ home }) => writeFileSync(join(home, 'file'), ''),
    { WHOLELOOP_HOME: 'file/store' },
  ],
  [
    'the client of a step is missing',
    'headless build',
    ({ wl }) => wl(['config', 'set', 'build-client', 'opencode', '--user']),
  ],
  [
    'the preview header has no value',
    'preview header',
    ({ wl }) => wl(['config', 'set', 'preview-header', 'x-preview:PREVIEW_SECRET']),
  ],
  [
    'an event cannot be read',
    'store event',
    async ({ home, wl }) => {
      const started = await wl(['plan', 'start', 'tidy-titles', '--type', 'fix', 'Tidy', '--json'])
      const { run: id } = JSON.parse(started.out)
      const file = join(home, 'store', 'runs', id, 'events.jsonl')
      writeFileSync(file, `${readFileSync(file, 'utf8')}{"broken":\n`)
    },
  ],
  [
    'a recipe is not valid',
    'recipe local-queue',
    ({ repo }) => {
      mkdirSync(join(repo, 'recipes', 'local-queue'), { recursive: true })
      writeFileSync(join(repo, 'recipes', 'local-queue', 'recipe.json'), '{}')
    },
  ],
  [
    'the environment of the commands is not valid',
    'run.project',
    () => {},
    {},
    { '.wholeloop/config.json': '{"bindings":{"run.project":{"channel":"radio"}}}' },
  ],
  [
    'the turns have an environment and the checks have none',
    'run.agent',
    () => {},
    {},
    {
      '.wholeloop/config.json':
        '{"bindings":{"run.agent":{"channel":"command","source":"fixture-box"}}}',
    },
  ],
  [
    'a template cannot be used',
    'spec template',
    () => {},
    {},
    { '.wholeloop/config.json': '{"spec-template":"docs/none.md"}' },
  ],
  ['there are no checks', 'checks', () => {}, {}, { 'package.json': '{}' }],
  [
    'the code host is not signed in',
    'code host',
    ({ bin }) => {
      rmSync(join(bin, 'gh'))
      writeExecutable(join(bin, 'gh'), '#!/bin/sh\nexit 1\n')
    },
  ],
  [
    'a client module does not load',
    'client example-client',
    async ({ home, wl }) => {
      const file = join(home, 'example-client.mjs')
      writeFileSync(file, 'invalid syntax')
      await wl(['config', 'set', 'client.example-client', file])
    },
  ],
])(
  'puts what is in the way first, with what to do: %s',
  async (_title, name, prepare, env, files) => {
    const machine = await healthy({ ...FILES, ...files })
    await prepare(machine)
    const extra = env?.WHOLELOOP_HOME
      ? { WHOLELOOP_HOME: join(machine.home, env.WHOLELOOP_HOME) }
      : env
    const { code, out } = await machine.wl(['doctor'], extra)
    const report = await machine.wl(['doctor', '--json'], extra)
    expect(code).toBe(1)
    expect(report.code).toBe(1)
    const findings: Checked[] = JSON.parse(report.out).findings
    const failed = findings.filter(({ ok }) => !ok)
    expect(failed.map((finding) => finding.name)).toContain(name)
    expect(out.startsWith('In the way\n  ✗ ')).toBe(true)
    const [first = '', ...rest] = out.split('\n\n')
    for (const finding of failed) {
      const line = first.split('\n').find((one) => one.includes(finding.detail.slice(0, 40))) ?? ''
      expect(line).toContain(finding.detail.replace(/[.;]*$/, ''))
      expect(line).toMatch(/Next: |\brun (?:wl|npm) |\badd \{|; set it where|To fix it, /)
    }
    expect(rest.join('\n\n')).not.toContain('✗')
    expect(out).toContain('Fix what is in the way, then run wl doctor again.')
    for (const finding of findings)
      expect(Object.keys(finding).sort()).toEqual(['detail', 'name', 'ok'])
  },
)

it('shows every check with --all, and marks as right only what is there', async () => {
  const { wl } = await healthy()
  const { code, out } = await wl(['doctor', '--all'])
  expect(code).toBe(0)
  const { findings } = JSON.parse((await wl(['doctor', '--all', '--json'])).out)
  for (const { name, detail } of findings) {
    expect(out).toContain(name)
    expect(out).toContain(detail)
  }
  expect(out).toContain('Code host: github')
  expect(out).toMatch(/· claude project +skills not installed/)
  expect(out).not.toMatch(/✓.*(?:not installed|none)/)
})

it('names what is worth a look apart from what is in the way', async () => {
  const { home, wl } = await healthy({
    ...FILES,
    'AGENTS.md': 'Never commit or push unless the person asks.\n',
  })
  writeFileSync(join(home, '.claude', 'skills', 'wl-plan', 'SKILL.md'), 'my own version\n')
  const { code, out } = await wl(['doctor'])
  expect(code, out).toBe(0)
  const [, look = ''] = out.split('\n\n')
  expect(look).toMatch(/^Worth a look\n/)
  expect(look).toMatch(/· claude user +.*edited wl-plan\/SKILL\.md/)
  expect(look).toMatch(/· guidance +1 sentence reads like a rule .* wl rules shows it\./)
})

it('says once what several checks share', () => {
  const missing = { ok: false, detail: 'example is not on your PATH', next: 'install example' }
  const lines = shortLines(
    [
      { name: 'headless plan', ...missing },
      { name: 'headless build', ...missing },
      { name: 'wl', ok: true, detail: '' },
    ],
    [],
    {
      version: '1.0.0',
      store: '~/store',
      clients: [
        { id: 'one', parts: ['rule'] },
        { id: 'two', parts: ['rule'] },
      ],
      steps: [
        { step: 'the plan', choice: 'one large' },
        { step: 'the build', choice: 'two small' },
      ],
      recipes: { loaded: 3, proposed: 0 },
    },
  ).join('\n')
  expect(lines).toContain(
    '✗ headless plan and headless build  example is not on your PATH. Next: install example.',
  )
  expect(lines).toMatch(/✓ clients +one and two: skills and rule\n/)
  expect(lines).toMatch(/✓ headless +one large for the plan; two small for the build\n/)
  expect(lines).toMatch(/✓ recipes +3 loaded\n/)
})

it('names the variable that a recipe in use lacks, and only of one in use', async () => {
  const { wl } = await healthy()
  const applied = await wl(['config', 'apply', 'sentry-errors'], { SENTRY_ORG: 'example' })
  expect(applied.out).toContain('Missing in this environment: SENTRY_AUTH_TOKEN, a token')
  expect(applied.out).not.toContain('SENTRY_ORG')
  const { code, out } = await wl(['doctor'], { SENTRY_ORG: 'example' })
  expect(code).toBe(1)
  expect(out).toContain(
    'recipe sentry-errors  SENTRY_PROJECT, SENTRY_AUTH_TOKEN are missing in this environment',
  )
  expect(out).not.toContain('linear-issues')
  expect((await wl(['config', 'detect'])).out).toMatch(
    /^Recipe linear-issues: .*needs LINEAR_API_KEY$/m,
  )
  const set = { SENTRY_ORG: 'example', SENTRY_PROJECT: 'web', SENTRY_AUTH_TOKEN: 'a-value-9f2c' }
  const whole = await wl(['doctor', '--all'], set)
  expect(whole.out).not.toContain('missing in this environment')
  expect(whole.out).not.toContain(set.SENTRY_AUTH_TOKEN)
})
