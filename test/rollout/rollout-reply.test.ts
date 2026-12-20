// The PR approves launch copy. A decision prepares a flag change, and read-back records it.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { findRun } from '../../src/state/runs.js'
import { SLUG } from '../helpers/flow.js'
import { tempDir } from '../helpers/temp.js'

import { call, decide, fixture, plan } from './fixture.js'

it.each(['direct', 'read first', 'changed command'] as const)(
  'records one reply with written baselines and a rollback check: %s',
  async (mode) => {
    const spec = plan
      .replace(
        'unverified — no baseline | at most 5%',
        'measured 2026-12-01 · metric.page-weight on https://example.com/post/ at 0%: 69132 bytes | at most baseline +5%',
      )
      .replace(
        '25% | always | Errors are low — checked by metric "errors" at most 5% | none',
        '10% | always | metric "errors" at most +5% over baseline and the person confirms the layout | the person sees a broken layout',
      )
      .replace('100% | always', '50% | 10% exit met')
      .replace(
        '\n\n## Rollout',
        '\n| bounce | guardrail | measured 2026-12-01 · dashboard, last 30 days: 90% | at most baseline (+0%) | person: dashboard | month | Friday |\n\n## Rollout',
      )
    const f = await fixture('command', spec)
    writeFileSync(f.errorFile, 'no data\n')
    expect((await f.invoke(['build', 'finish', SLUG])).code).toBe(0)
    expect((await f.invoke(['pr', SLUG])).code).toBe(0)
    f.merge(readFileSync(join(f.gh.bin, 'body.md'), 'utf8'))
    expect((await f.invoke(['release', SLUG])).code).toBe(0)
    writeFileSync(f.errorFile, '70749 bytes\n')
    writeFileSync(f.exposureFile, '10%\n')
    expect((await f.invoke(decide('adopt', 'The existing step is 10%.'))).code).toBe(0)
    const shown = await f.invoke(call)
    const rule = '10% rollback: the person sees a broken layout'
    const exit =
      '10% exit: metric "errors" at most +5% over baseline and the person confirms the layout'
    expect(shown.out).toContain('70,749 bytes, +2.3% over 69,132 bytes, limit +5%')
    expect(shown.out).toContain('measured 2026-12-01')
    expect(shown.out).toContain(`wl confirm ${SLUG} '${rule}' --not --note`)
    expect(shown.out).not.toContain(`wl confirm ${SLUG} '50% entry: 10% exit met'`)
    const args = ['confirm', SLUG, rule, '--note', 'The layout is intact.']
    expect(await f.invoke(args)).toMatchObject({
      code: 3,
      err: expect.stringContaining('--not --note'),
    })
    expect((await f.invoke(['confirm', SLUG, exit, '--note', 'The layout is intact.'])).code).toBe(
      0,
    )
    const blocked = await f.invoke(decide('widen', 'Review what still blocks widening.'))
    expect(blocked.code).toBe(3)
    expect(blocked.err).not.toContain('exit: the person confirms the layout')
    expect(blocked.err).toContain(`wl confirm ${SLUG} '${rule}' --not --note`)
    expect(blocked.err).toContain(`wl learn ${SLUG} --metric bounce --value`)
    const home = tempDir()
    mkdirSync(join(home, 'projects', 'example'), { recursive: true })
    const sessionFile = join(home, 'projects', 'example', 'one-reply.jsonl')
    const session = { CLAUDE_CONFIG_DIR: home, CLAUDE_CODE_SESSION_ID: 'one-reply' }
    const speak = () =>
      writeFileSync(
        sessionFile,
        JSON.stringify({
          type: 'user',
          timestamp: new Date(Date.now() + 1).toISOString(),
          message: { content: 'The layout is intact, bounce is 89%, and I decide to widen.' },
        }) + '\n',
      )
    const recordInputs = async () => {
      expect(
        (await f.invoke(['confirm', SLUG, exit, '--note', 'The layout is intact.'], session)).code,
      ).toBe(0)
      expect((await f.invoke([...args, '--not'], session)).code).toBe(0)
      const reading = await f.invoke(
        ['learn', SLUG, '--metric', 'bounce', '--value', '89%', '--json'],
        session,
      )
      expect(reading.code, reading.err).toBe(0)
      expect(JSON.parse(reading.out).metrics[0]).toMatchObject({
        baseline: {
          value: 90,
          unit: '%',
          provenance: expect.stringContaining('measured 2026-12-01 · dashboard'),
        },
        evidence: 'declared by the person',
      })
    }
    speak()
    await recordInputs()
    if (mode === 'changed command') {
      // The automatic reader changed after the reply. The refusal must name it, even
      // though the check and the bounce reading also changed the displayed criteria.
      writeFileSync(f.errorFile, '70750 bytes\n')
      const changed = await f.invoke(decide('widen', 'All criteria are met.'), session)
      expect(changed.code).toBe(3)
      expect(changed.err).toContain('The state changed:')
      expect(changed.err).toContain('70,750 bytes')
      expect(changed.err).not.toContain('the person sees a broken layout read')
      return
    }
    if (mode === 'read first') expect((await f.invoke(call, session)).code).toBe(0)
    const widened = await f.invoke(
      decide('widen', 'All criteria are met and the rollback does not apply.'),
      session,
    )
    expect(widened.code, widened.err).toBe(0)
    expect(widened.out).toContain('entry: 10% exit met · met')
    expect(findRun(f.store, f.repo, SLUG)?.rollout?.pending?.percent).toBe(50)
  },
)
