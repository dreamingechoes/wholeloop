// Skill commands come from the active adapter, or from the only client installed in the scope.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { specPath } from '../../src/plan/workspace.js'
import { committedBuild, SLUG, SPEC } from '../helpers/flow.js'
import { memoryIo } from '../helpers/io.js'
import { tempDir, tempRepo } from '../helpers/temp.js'

describe.each([
  ['claude', 'Claude Code', { CLAUDE_CODE_SESSION_ID: 'session' }, '/'],
  ['codex', 'Codex', { CODEX_THREAD_ID: 'thread' }, '$'],
] as const)('skill prompts for %s', (client, label, session, prefix) => {
  it('uses the client form at next, approval, release and install', async () => {
    const { repo, io } = await committedBuild()
    const home = tempDir()
    const env = {
      HOME: home,
      CODEX_HOME: join(home, '.codex'),
      CLAUDE_CONFIG_DIR: join(home, '.claude'),
      CODEX_THREAD_ID: undefined,
      CLAUDE_CODE_SESSION_ID: undefined,
      ...session,
    }
    const call = async (...args: string[]) => {
      const out = io(env)
      expect(await run(args, out), out.stderr.join('\n')).toBe(0)
      return out.stdout.join('\n')
    }
    expect(await call('install', client)).toContain(
      `Restart ${label}, then try: ${prefix}wl-plan <idea>`,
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
      `Next: once the change has had time to show its effect, ${prefix}wl-learn ${SLUG}`,
    )
    expect(await call('next')).toBe(`Nothing is in progress here.\n  ${prefix}wl-plan <idea>`)
    const slug = 'export-titles'
    await call('plan', 'start', slug, 'Export titles')
    writeFileSync(specPath(repo, slug), SPEC.replace(SLUG, slug))
    expect(await call('plan', 'approve', slug)).toBe(
      `Approved ${slug}. Next: build it now with ${prefix}wl-build ${slug}.`,
    )
    expect(await call('next')).toBe(
      `${slug} is approved and ready to build.\n  ${prefix}wl-build ${slug}\nFollow it now.`,
    )
    expect(JSON.parse(await call('next', '--json'))).toMatchObject({
      skill: 'wl-build',
      args: slug,
      command: `${prefix}wl-build ${slug}`,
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
