// The PR approves launch copy. A decision prepares a flag change, and read-back records it.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { findRun } from '../../src/state/runs.js'
import { readRunFile } from '../../src/state/store.js'
import { SLUG } from '../helpers/flow.js'

import { call, decide, fixture } from './fixture.js'

it('takes the merged launch edits and records only exposure read back at each step', async () => {
  const f = await fixture('command')
  const asked = () => (existsSync(f.gh.log) ? readFileSync(f.gh.log, 'utf8') : '')
  const before = asked()
  const refused = await f.invoke(['pr', SLUG])
  expect(refused.code, refused.err).toBe(3)
  expect(refused.err).toContain('needs launch.md')
  expect(asked()).toBe(before)
  const finish = await f.invoke(['build', 'finish', SLUG, '--json'])
  expect(finish.code, finish.err).toBe(0)
  const launch = JSON.parse(finish.out).launchFile
  expect(readFileSync(launch, 'utf8')).toContain('Checkout will reach {percent}% of readers.')
  const opened = await f.invoke(['pr', SLUG])
  expect(opened.code, opened.err).toBe(0)
  const body = readFileSync(join(f.gh.bin, 'body.md'), 'utf8')
  expect(body).toContain('## Launch notes')
  expect(body).toContain('## Before release')
  expect(body).toContain('- [ ] Set flag.checkout to 25%.')
  expect(body).toContain('- [ ] Send the launch message to support via weekly brief.')
  expect(body).toContain('- [ ] The checklist looks clear')
  f.merge(
    body
      .replace('Checkout will reach', 'The approved update reaches')
      .replace('[ ] Set flag.checkout', '[x] Set flag.checkout'),
  )
  const release = await f.invoke(['release', SLUG])
  expect(release.code, release.err).toBe(0)
  expect(release.out).toContain('The approved update reaches')
  expect(release.out).toContain('Warning: before-release items left unchecked:')
  expect(release.out).toContain('wl-rollout')
  expect((await f.invoke(['next'])).out).toContain('flag.checkout at unavailable, read exposure')
  const initial = await f.invoke([...call, '--json'])
  expect(initial.code, initial.err).toBe(0)
  expect(JSON.parse(initial.out).rollout).toMatchObject({
    step: null,
    exposure: { percent: 0, evidence: 'observed' },
    due: 'decide',
    criteria: expect.arrayContaining([
      expect.objectContaining({ kind: 'guardrail', value: '1 %', met: true }),
    ]),
  })

  expect(await f.invoke([...call, '--exposure', '25'])).toMatchObject({
    code: 3,
    err: `A command reads this flag.\nNext: record the person's decision with wl rollout ${SLUG} --decision widen --note "<why>", then read the flag back with wl rollout ${SLUG} --applied after they apply the change.`,
  })

  const widened = await f.invoke(decide('widen', 'The guardrail holds.'))
  expect(widened.code, widened.err).toBe(0)
  expect(
    JSON.parse((await f.invoke(['status', '--json'])).out).runs[0].decisionState.rollout,
  ).toMatch(/^[a-f0-9]{64}$/)
  expect(widened.out).toContain('Prepared change: printf "%s" "25"')
  expect(widened.out).toContain('prepare with prepare-brief')
  expect(widened.out).toContain('The approved update reaches 25%')
  expect(existsSync(f.touched)).toBe(false)
  expect((await f.invoke([...call, '--applied'])).err).toContain('the read-back was 0%')
  expect(JSON.parse((await f.invoke(['status', '--json'])).out).runs[0].rollout).toMatchObject({
    due: 'apply',
    steps: [],
    pending: { percent: 25, evidence: 'prepared' },
  })
  const sent = await f.invoke([...call, '--sent', 'support', '--note', 'In the weekly brief.'])
  expect(sent.code, sent.err).toBe(0)
  expect(sent.out).toContain('declared by the person')
  writeFileSync(f.exposureFile, '25%\n')
  const applied = await f.invoke([...call, '--applied', '--json'])
  expect(applied.code, applied.err).toBe(0)
  expect(JSON.parse(applied.out).rollout).toMatchObject({
    step: 1,
    pending: null,
    steps: [{ decision: 'widen', exposure: { percent: 25, evidence: 'observed' } }],
    sent: [{ audience: 'support', evidence: 'declared by the person' }],
  })
  writeFileSync(f.errorFile, '8%\n')
  const failed = await f.invoke(decide('widen', 'It should be fine.'))
  expect(failed.code).toBe(3)
  expect(failed.err).toContain('exit: Errors are low')
  const held = await f.invoke(decide('hold', 'Errors are above the limit.'))
  expect(held.code, held.err).toBe(0)
  expect(held.out).toContain('Decision: hold')
  expect((await f.invoke(['next'])).out).toContain('flag.checkout at 25% (step 1)')
  const rollback = await f.invoke(decide('rollback', 'The exit criteria failed.'))
  expect(rollback.code, rollback.err).toBe(0)
  expect(rollback.out).toContain('Prepared change: printf "%s" "0"')
  writeFileSync(f.exposureFile, '0%\n')
  expect((await f.invoke([...call, '--applied'])).code).toBe(0)
  expect(existsSync(f.touched)).toBe(false)
  const recorded = findRun(f.store, f.repo, SLUG)
  const notes = readRunFile(f.store, recorded?.id ?? '', 'release.md') ?? ''
  expect(notes).toContain('widen to 25% (observed)')
  expect(notes).toContain('rollback to 0% (observed)')
  expect(notes).toContain('Sent to support (declared by the person)')
  expect(notes).toContain('Approvals:')
})
