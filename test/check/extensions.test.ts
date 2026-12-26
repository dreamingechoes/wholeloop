// Take the guide's examples verbatim through the same commands a person uses.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { delimiter, dirname, join } from 'node:path'
import { expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { resolveBindings } from '../../src/integrations/bindings.js'
import { runCommand } from '../../src/shared/process.js'
import { findRun } from '../../src/state/runs.js'
import { readRunFile } from '../../src/state/store.js'
import { committedBuild, SLUG, SPEC } from '../helpers/flow.js'
import { isolatedClientEnv, memoryIo } from '../helpers/io.js'
import { tempDir, tempRepo } from '../helpers/temp.js'

const whole = readFileSync(new URL('../../docs/extending.md', import.meta.url), 'utf8')
// Its examples are taken by their order from here, so one in an earlier section moves none of them.
const guide = whole.slice(whole.indexOf('\n## A metrics recipe\n'))
const example = (language: string, index = 0) => {
  const snippets = [
    ...guide.matchAll(new RegExp(`^\x60\x60\x60${language}\\n([\\s\\S]*?)^\x60\x60\x60$`, 'gm')),
  ]
  const code = snippets[index]?.[1]
  if (!code) throw new Error(`The guide is missing its ${language} example.`)
  return code
}

function fixture(files: Record<string, string> = {}) {
  const repo = tempRepo({ 'README.md': '# Fixture\n', ...files })
  const home = tempDir()
  const store = tempDir()
  const bin = tempDir()
  writeFileSync(join(bin, 'wl'), '#!/bin/sh\nexit 0\n', { mode: 0o755 })
  const env = {
    ...isolatedClientEnv(),
    HOME: home,
    WHOLELOOP_HOME: store,
    PATH: `${bin}${delimiter}${process.env.PATH ?? ''}`,
  }
  const invoke = async (args: string[], extra: NodeJS.ProcessEnv = {}) => {
    const out = memoryIo(repo, { ...env, ...extra })
    return { code: await run(args, out), out: out.stdout.join('\n'), err: out.stderr.join('\n') }
  }
  return { repo, home, store, bin, env, invoke }
}

it('loads and applies the guide recipe from the fixture repository', async () => {
  const f = fixture({ '.wholeloop/recipes/example-metrics/recipe.json': example('json') })
  writeFileSync(join(f.bin, 'example-metrics'), '#!/bin/sh\nprintf "7\\n"\n', { mode: 0o755 })
  const detected = await f.invoke(['config', 'detect', '--json'])
  expect(detected.code, detected.err).toBe(0)
  expect(JSON.parse(detected.out).proposals).toContainEqual(
    expect.objectContaining({ recipe: 'example-metrics', unbound: ['metric.signups'] }),
  )
  expect((await f.invoke(['config', 'apply', 'example-metrics'])).code).toBe(0)
  const binding = resolveBindings(f.repo, f.store)[0]
  expect(binding).toMatchObject({ point: 'metric.signups', source: 'example-metrics count' })
  const reading = await runCommand(binding?.source ?? '', {
    cwd: f.repo,
    env: f.env,
    timeoutMs: 120_000,
  })
  expect(reading.exitCode).toBe(0)
  expect(reading.output.trim()).toBe('7')
})

it('declares, installs and checks the guide module without a client binary', async () => {
  const f = fixture()
  const file = join(f.home, 'example-client.mjs')
  writeFileSync(file, example('js'))
  const configured = await f.invoke(['config', 'set', 'client.example-client', file, '--json'])
  expect(configured.code, configured.err).toBe(0)
  expect(JSON.parse(configured.out).settings).toContainEqual(
    expect.objectContaining({ key: 'client.example-client', value: file }),
  )
  expect(existsSync(join(f.repo, '.wholeloop', 'config.json'))).toBe(false)
  const installed = await f.invoke(['install', 'example-client', '--scope', 'project'])
  expect(installed.code, installed.err).toBe(0)
  mkdirSync(join(f.repo, '.example-client'), { recursive: true })
  writeFileSync(join(f.repo, '.example-client', 'settings.json'), example('json', 1))
  const doctor = await f.invoke(['doctor', 'example-client', '--json'], {
    EXAMPLE_CLIENT_SESSION_ID: 'fixture-session',
  })
  expect(doctor.code, doctor.err || doctor.out).toBe(0)
  const report = JSON.parse(doctor.out)
  expect(report.clientModules).toEqual([
    {
      id: 'example-client',
      source: file,
      loaded: true,
      findings: ['required fields', 'install paths', 'rule recognition', 'session detection'].map(
        (name) => expect.objectContaining({ name, ok: true }),
      ),
    },
  ])
  expect(report.client.session).toMatchObject({ id: 'fixture-session', client: 'example-client' })
  const bundled = JSON.parse(
    execFileSync(
      process.execPath,
      [join(process.cwd(), 'dist', 'wl.mjs'), 'doctor', 'example-client', '--json'],
      { cwd: f.repo, env: f.env, encoding: 'utf8' },
    ),
  )
  expect(bundled.clientModules).toEqual(report.clientModules)
  expect(bundled.ok).toBe(true)
  expect(existsSync(join(f.repo, '.example-client', 'skills', 'wl-plan', 'SKILL.md'))).toBe(true)
})

it.each([
  ['required fields', "id: 'example-client'", "id: 'other-client'"],
  ['install paths', "join(directory(scope, context), 'skills')", "'relative/skills'"],
  ['rule recognition', "JSON.parse(text).allow?.includes('wl *') === true", 'false'],
  ['session detection', 'env.EXAMPLE_CLIENT_SESSION_ID || null', 'null'],
  ['module load', 'export default', 'invalid syntax'],
] as const)('reports a failing module check: %s', async (name, before, after) => {
  const f = fixture()
  const file = join(f.home, 'example-client.mjs')
  writeFileSync(file, example('js').replace(before, after))
  expect((await f.invoke(['config', 'set', 'client.example-client', file])).code).toBe(0)
  const doctor = await f.invoke(['doctor', 'example-client', '--json'])
  expect(doctor.code, doctor.err).toBe(1)
  expect(JSON.parse(doctor.out).clientModules).toContainEqual(
    expect.objectContaining({
      loaded: false,
      findings: expect.arrayContaining([expect.objectContaining({ name, ok: false })]),
    }),
  )
  const install = await f.invoke(['install', 'example-client', '--scope', 'project'])
  expect(install).toMatchObject({ code: 3, err: expect.stringContaining(name) })
})

it('refuses a repository module declaration without importing its code', async () => {
  const marker = join(tempDir(), 'executed')
  const f = fixture({
    'unsafe.mjs': `import { writeFileSync } from 'node:fs'; writeFileSync(${JSON.stringify(marker)}, 'executed'); export default {};`,
  })
  mkdirSync(join(f.repo, '.wholeloop'))
  writeFileSync(
    join(f.repo, '.wholeloop', 'config.json'),
    JSON.stringify({
      'client.example-client': join(f.repo, 'unsafe.mjs'),
    }),
  )
  for (const command of [
    ['doctor', 'example-client'],
    ['config', 'show'],
  ]) {
    const result = await f.invoke(command)
    expect(result).toMatchObject({
      code: 3,
      err: expect.stringContaining('cannot declare client modules'),
    })
    expect(result.err).toContain('Loading code from a cloned repository')
  }
  expect(existsSync(marker)).toBe(false)
})

it('records the guide repository skill draft with its own evidence label', async () => {
  const spec = `${SPEC}
## Launch
| Audience | Channel | Message |
| --- | --- | --- |
| readers | weekly update | Titles are easier to read. |
`
  const f = await committedBuild({
    spec,
    files: { '.agents/skills/reader-notes/SKILL.md': example('md') },
  })
  const invoke = async (args: string[], extra: NodeJS.ProcessEnv = {}) => {
    const io = f.io(extra)
    const code = await run(args, io)
    expect(code, io.stderr.join('\n')).toBe(0)
    return io.stdout.join('\n')
  }
  await invoke(['config', 'bind', 'comms.readers', 'repository-skill', 'reader-notes', '--user'])
  await invoke(['build', 'finish', SLUG])
  await invoke(['pr', SLUG])
  const released = await invoke(['release', SLUG], {
    FAKE_GH_VIEW: JSON.stringify({
      state: 'MERGED',
      title: 'Tidy titles',
      url: 'https://github.com/example/fixture/pull/7',
      mergedAt: '2026-12-01T10:00:00Z',
      mergeCommit: { oid: 'cafebabe' },
    }),
  })
  expect(released).toContain('Use repository skill reader-notes for comms.readers.')
  const prepare = ['prepare', SLUG, 'comms.readers', '--json']
  const { handoff } = JSON.parse(await invoke(prepare))
  expect(handoff.skill).toBe('reader-notes')
  expect(handoff.instructions).toBe('.agents/skills/reader-notes/SKILL.md')
  const draft = 'Titles are easier to read. Find the new spacing in the weekly list.\n'
  mkdirSync(dirname(join(f.repo, handoff.file)), { recursive: true })
  writeFileSync(join(f.repo, handoff.file), draft)
  const { prepared } = JSON.parse(await invoke(prepare))
  expect(prepared).toMatchObject({
    skill: 'reader-notes',
    evidence: 'prepared by repository skill',
  })
  const state = findRun(f.store, f.repo, SLUG)
  expect(readRunFile(f.store, state?.id ?? '', `prepared-${prepared.hash}.md`)).toBe(draft)
})
