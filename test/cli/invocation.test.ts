// Skill commands come from the active adapter, or from the only client installed in the scope.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ADAPTERS } from '../../adapters/index.js'
import { run } from '../../src/cli/run.js'
import { UNHEARD_LINE } from '../../src/person/heard.js'
import { specPath } from '../../src/workspace/paths.js'
import { adapterFixture } from '../helpers/adapter-fixture.js'
import { committedBuild, SLUG, SPEC } from '../helpers/flow.js'
import { memoryIo } from '../helpers/io.js'
import { tempDir, tempRepo } from '../helpers/temp.js'

describe.each(Object.values(ADAPTERS))('skill prompts for $id', (adapter) => {
  it('uses the client form at next, approval, release and install', async () => {
    const { repo, io } = await committedBuild()
    const f = adapterFixture(adapter)
    const { id, label } = adapter
    const invoke = adapter.invoke.bind(adapter)
    const env = {
      HOME: f.context.home,
      ...Object.fromEntries(adapter.environment.configVariables.map((name) => [name, f.env[name]])),
      // A session without records, so approval goes ahead without a check of the person (#275).
      ...Object.fromEntries(
        Object.entries(f.sessionEnv).map(([name, value]) => [name, `${value}-unrecorded`]),
      ),
    }
    const call = async (...args: string[]) => {
      const out = io(env)
      expect(await run(args, out), out.stderr.join('\n')).toBe(0)
      return out.stdout.join('\n')
    }
    expect(await call('install', id)).toContain(
      `Restart ${label}, then try: ${invoke('wl-plan', '<idea>')}`,
    )
    await call('pr', SLUG)
    const release = io({
      ...env,
      FAKE_GH_VIEW: JSON.stringify({
        state: 'MERGED',
        title: 'Trim titles',
        url: 'https://example.invalid/pr/1',
        mergedAt: '2026-12-01T10:00:00Z',
        mergeCommit: { oid: 'abc' },
      }),
    })
    expect(await run(['release', SLUG], release)).toBe(0)
    expect(release.stdout.join('\n').split('\n').at(-1)).toBe(
      `Next: once the change has had time to show its effect, ${invoke('wl-learn', SLUG)}`,
    )
    expect(await call('next')).toBe(
      `Nothing is in progress here.\n  ${invoke('wl-plan', '<idea>')}`,
    )
    const slug = 'export-titles'
    await call('plan', 'start', slug, 'Export titles')
    writeFileSync(specPath(repo, slug), SPEC.replace(SLUG, slug))
    expect(await call('plan', 'approve', slug)).toBe(
      `Approved by the person: ${slug}. Next: build it now with ${invoke('wl-build', slug)}.\nUsually: unknown, because the records of this client do not say its model\n${UNHEARD_LINE}`,
    )
    expect(await call('next')).toBe(
      `${slug} is approved and ready to build.\n  ${invoke('wl-build', slug)}\nFollow it now.`,
    )
    expect(JSON.parse(await call('next', '--json'))).toMatchObject({
      skill: 'wl-build',
      args: slug,
      command: `${invoke('wl-build', slug)}`,
    })
    expect(JSON.parse(await call('plan', 'approve', slug, '--json'))).toMatchObject({
      skill: 'wl-build',
      args: slug,
    })
  })
})

it('uses the only installed project client outside a session, and the default when ambiguous', async () => {
  const repo = tempRepo()
  const home = tempDir()
  const env = { HOME: home, WHOLELOOP_HOME: tempDir() }
  const next = async (...args: string[]) => {
    const io = memoryIo(repo, env)
    expect(await run(args, io)).toBe(0)
    return io.stdout.join('\n')
  }
  expect(await next('next')).toContain('  /wl-plan <idea>')
  await next('install', 'codex', '--scope', 'project')
  expect(await next('next')).toContain('  $wl-plan <idea>')
  await next('install', 'claude')
  expect(await next('next')).toContain('  /wl-plan <idea>')
})

it('rejects a fixed skill prefix in the core or the shared skills', () => {
  const fixed = /[/$]wl-[a-z][a-z-]*/
  expect('Next: /wl-build tidy-titles').toMatch(fixed)
  for (const dir of ['src', 'skills'])
    for (const file of readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((name) =>
      /\.(md|ts)$/.test(name),
    ))
      expect(readFileSync(join(dir, file), 'utf8'), `${dir}/${file}`).not.toMatch(fixed)
})
