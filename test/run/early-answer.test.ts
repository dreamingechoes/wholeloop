// What a person reads when they answer before there is a spec to approve (#623).
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { askedWords, notReadyText, SPEC_READY } from '../../src/run/reply.js'
import { findRun } from '../../src/state/runs.js'
import { readRun } from '../../src/state/store.js'
import { SPEC } from '../helpers/flow.js'
import { fixture, idea } from './headless-fixture.js'

const DRAFT = SPEC.replace(/(## Acceptance criteria\n)[\s\S]*?(?=\n## )/, '$1')
const APPROVE = 'I approve the spec as written.'

async function planned(spec: string) {
  const f = await fixture()
  await f.invoke(['policy', 'grant', '--without-walls', '--until', 'planned', '--hours', '0.02'])
  const { result } = await f.invoke(idea, {
    WHOLELOOP_TEST_RUN_SPEC: spec,
    ...(spec === DRAFT ? { WHOLELOOP_TEST_RUN_UNREADY: '1' } : {}),
  })
  const { slug } = result
  const reply = (extra: NodeJS.ProcessEnv = {}) =>
    f.invoke(['run', slug, '--reply', APPROVE], extra)
  const kinds = () => readRun(f.store, result.run).map(({ type }) => type)
  return { ...f, slug, result, reply, kinds }
}

it.each([
  ['tries to approve it', undefined],
  ['only corrects it', 'corrects-only'],
])('asks again for a spec that was not ready, when the turn %s', async (_, mode) => {
  const f = await planned(DRAFT)
  expect(f.result.stop).toMatchObject({
    reason: 'person',
    message: expect.stringMatching(
      /^There is nothing to approve yet, because the spec still has a problem: .*criteri/i,
    ),
    next: `wl run ${f.slug} --reply "<answer>"`,
  })
  expect(f.result.approve).toBeUndefined()

  const corrected = {
    WHOLELOOP_TEST_RUN_CORRECTED: SPEC.replaceAll('<slug>', f.slug),
    ...(mode ? { WHOLELOOP_TEST_RUN_MODE: mode } : {}),
  }
  const early = await f.reply(corrected)
  expect(early, JSON.stringify(early.result)).toMatchObject({
    code: 3,
    result: { stop: { reason: 'person', step: 'plan', message: SPEC_READY } },
  })
  expect(f.kinds()).not.toContain('plan.approved')
  // The same as wl plan check shows, so nobody has to look for the file first.
  const { approve } = (await f.invoke(['plan', 'check', f.slug])).result
  expect(early.result.approve).toEqual(approve)
  expect(approve.criteria.length).toBeGreaterThan(0)
  const shown = await f.text(['run', f.slug])
  expect(shown).toContain(`${SPEC_READY}\nTo approve: `)
  expect(shown).toContain(approve.criteria[0])

  const second = await f.reply()
  expect(second, JSON.stringify(second.result)).toMatchObject({
    code: 0,
    result: { endpoint: 'planned' },
  })
  expect(findRun(f.store, f.root, f.slug)?.specHash).toBeTruthy()
})

it('refuses as before when the text changed after the person had seen it', async () => {
  const f = await planned(SPEC)
  expect(f.result.stop.message).toBe('The checked spec needs the person’s approval.')
  expect(f.result.approve.goal).toBeTruthy()
  // What nobody checked is not shown as if it could be approved.
  const file = join(f.root, f.result.approve.file)
  const text = readFileSync(file, 'utf8')
  writeFileSync(file, text.replace('## Goal\n', '## Goal\nNot checked. '))
  expect((await f.invoke(['run', f.slug])).result.approve).toBeUndefined()
  writeFileSync(file, text)

  const changed = SPEC.replaceAll('<slug>', f.slug).replace('## Goal\n', '## Goal\nAnd more. ')
  const { code, result } = await f.reply({ WHOLELOOP_TEST_RUN_CORRECTED: changed })
  expect(code).toBe(3)
  expect(result.stop).toMatchObject({
    reason: 'refused',
    message: expect.stringContaining('The person has not answered since they were asked'),
  })
  expect(f.kinds()).not.toContain('plan.approved')
})

it('says what wl found before the last words of the client', () => {
  const message = notReadyText(['Name a goal.', 'Name a check.'])
  expect(message).toBe(
    'There is nothing to approve yet, because the spec still has 2 problems: Name a goal; Name a check.',
  )
  const stop = { reason: 'person', step: 'plan', message } as const
  expect(askedWords(stop, { message: 'The spec is ready.' })).toBe(
    `${message} It said: The spec is ready.`,
  )
  expect(askedWords(stop, undefined)).toBeUndefined()
})
