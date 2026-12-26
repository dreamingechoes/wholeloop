// The PR approves launch copy. A decision prepares a flag change, and read-back records it.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { findRun } from '../../src/state/runs.js'
import { refusedElsewhere } from '../helpers/elsewhere.js'
import { SLUG } from '../helpers/flow.js'
import { tempDir } from '../helpers/temp.js'

import { call, decide, fixture, plan } from './fixture.js'

it('stores flag read and template together while rejecting placeholders that cannot be rendered', async () => {
  const f = await fixture('command')
  const bind = ['config', 'bind', 'flag.checkout', 'person', 'the flag dashboard', '--change']
  expect((await f.invoke([...bind, 'Set {percent}%'])).code).toBe(2)
  const template = 'Set {flag} to {percent}%.'
  const updated = await f.invoke([...bind, template, '--json'])
  expect(updated.code, updated.err).toBe(0)
  expect(JSON.parse(updated.out).integrations).toContainEqual({
    point: 'flag.checkout',
    channel: 'person',
    source: 'the flag dashboard',
    change: template,
  })
})

it('needs a separate confirmation for the person part and retains its note', async () => {
  const f = await fixture(
    'command',
    plan.replace('at most 5% | none', 'at most 5% and the person confirms the layout | none'),
  )
  expect((await f.invoke(['build', 'finish', SLUG])).code).toBe(0)
  expect((await f.invoke(['pr', SLUG])).code).toBe(0)
  f.merge(readFileSync(join(f.gh.bin, 'body.md'), 'utf8'))
  expect((await f.invoke(['release', SLUG])).code).toBe(0)
  writeFileSync(f.exposureFile, '25%\n')
  expect((await f.invoke(decide('widen', 'Review the next step.'))).code).toBe(3)
  expect((await f.invoke(call)).out.split('\n')[0]).toContain('read 25%, last recorded 0%')
  expect(findRun(f.store, f.repo, SLUG)?.rollout?.steps).toEqual([])
  const driftHome = tempDir()
  mkdirSync(join(driftHome, 'projects', 'example'), { recursive: true })
  writeFileSync(
    join(driftHome, 'projects', 'example', 'rollout-drift.jsonl'),
    '{"type":"user","timestamp":"2026-12-01T00:00:00Z","message":{"content":"An earlier message."}}\n',
  )
  expect(
    await f.invoke(decide('adopt', 'Record existing exposure.'), {
      CLAUDE_CONFIG_DIR: driftHome,
      CLAUDE_CODE_SESSION_ID: 'rollout-drift',
    }),
  ).toMatchObject({ code: 3, err: expect.stringContaining('The person has not answered') })
  expect((await f.invoke(decide('restore', 'Return to the recorded flag setting.'))).out).toContain(
    'Prepared change: printf "%s" "0"',
  )
  expect(existsSync(f.touched)).toBe(false)
  writeFileSync(f.exposureFile, '0%\n')
  expect((await f.invoke([...call, '--applied'])).code).toBe(0)
  writeFileSync(f.exposureFile, '25%\n')
  expect((await f.invoke(decide('adopt', 'I applied the 25% step.'))).code).toBe(0)
  expect(findRun(f.store, f.repo, SLUG)?.rollout?.steps.at(-1)).toMatchObject({
    correction: 'adopt',
    note: 'I applied the 25% step.',
    exposure: { percent: 25, evidence: 'observed' },
  })
  expect((await f.invoke(decide('widen', 'The evidence is still incomplete.'))).code).toBe(3)
  const shown = await f.invoke(call)
  expect(shown.out).toContain('wl confirm')
  const args = [
    'confirm',
    SLUG,
    '25% exit: Errors are low — checked by metric "errors" at most 5% and the person confirms the layout',
    '--note',
    'The layout fits.',
  ]
  const home = tempDir()
  mkdirSync(join(home, 'projects', 'example'), { recursive: true })
  writeFileSync(
    join(home, 'projects', 'example', 'confirm-session.jsonl'),
    '{"type":"user","timestamp":"2020-01-01T00:00:00Z","message":{"content":"An old reply."}}\n',
  )
  expect(
    (await f.invoke(args, { CLAUDE_CONFIG_DIR: home, CLAUDE_CODE_SESSION_ID: 'confirm-session' }))
      .code,
  ).toBe(3)
  expect((await f.invoke(args)).code).toBe(0)
  const widened = await f.invoke(decide('widen', 'Both parts are met.'))
  expect(widened.code, widened.err).toBe(0)
  expect(widened.out).toContain('Checked by the person: The layout fits.')
  expect(widened.out).toContain('(observed)')
  expect((await f.invoke(['status'])).out).toContain('1 checked by the person')
  expect((await f.invoke(['status', SLUG])).out).toContain('The layout fits.')
})

it('carries a manual Success confirmation to release and learn', async () => {
  const f = await fixture('person')
  expect((await f.invoke(['build', 'finish', SLUG])).code).toBe(0)
  expect((await f.invoke(['pr', SLUG])).code).toBe(0)
  expect(
    (
      await f.invoke([
        'confirm',
        SLUG,
        'The checklist looks clear',
        '--note',
        'All items are legible.',
      ])
    ).code,
  ).toBe(0)
  f.merge(readFileSync(join(f.gh.bin, 'body.md'), 'utf8'))
  const release = await f.invoke(['release', SLUG])
  expect(release.out).toContain('Checked by the person: The checklist looks clear')
  const learn = await f.invoke(['learn', SLUG, '--no-wait'])
  expect(learn.out).toContain('checked by the person: All items are legible.')
})

it('asks for an unbound person metric and retains its declared comparison baseline', async () => {
  const withBounce = plan.replace(
    '\n\n## Rollout',
    '\n| bounce | guardrail | 8% (declared 2026-12-01 · dashboard) | at most 10% | person: dashboard | day | Friday |\n\n## Rollout',
  )
  const f = await fixture('command', withBounce)
  expect((await f.invoke(['build', 'finish', SLUG])).code).toBe(0)
  expect((await f.invoke(['pr', SLUG])).code).toBe(0)
  f.merge(readFileSync(join(f.gh.bin, 'body.md'), 'utf8'))
  expect((await f.invoke(['release', SLUG])).code).toBe(0)
  expect((await f.invoke(call)).out).toContain(`wl learn ${SLUG} --metric bounce`)
  const given = ['learn', SLUG, '--metric', 'bounce', '--value', '0%', '--json']
  await refusedElsewhere('metrics/read 1', given, { cwd: f.repo, env: f.env() })
  const value = await f.invoke(given)
  expect(value.code, value.err).toBe(0)
  expect(JSON.parse(value.out).metrics[0]).toMatchObject({
    value: 0,
    evidence: 'declared by the person',
    baseline: { value: 8, provenance: expect.stringContaining('declared by the person') },
  })
  const widen = decide('widen', 'The readings are within their limits.')
  await refusedElsewhere('rollout/command 1', widen, { cwd: f.repo, env: f.env() })
  const widened = await f.invoke(widen)
  expect(widened.code, widened.err).toBe(0)
  expect(widened.out).toContain('(declared by the person)')
})
