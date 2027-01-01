// Nothing of a turn goes on without wl, however it ended (#609).
import { expect, it } from 'vitest'
import { alive, crashDuring } from '../helpers/crash.js'
import { boxed, left, PLACE, told } from './environment-fixture.js'
import { idea } from './headless-fixture.js'
import { type Fixture, grant, only } from './recovery-fixture.js'

const ends = (f: Fixture) => told(f).filter(({ purpose }) => purpose === 'end')

it('ends a turn that reaches its limit', async () => {
  const f = await boxed()
  await grant(f, 'planned', '--tokens', '100,100', '--hours', `${1 / 3600},0.1`)
  const { result } = await f.invoke(idea, { WHOLELOOP_TEST_RUN_MODE: 'timeout' })
  expect(result.stop).toMatchObject({ reason: 'timeout' })
  expect(ends(f)).toHaveLength(1)
  expect(left(f)).toEqual([])
})

it('removes what a controller that died left, and goes on', async () => {
  const f = await boxed()
  await grant(f, 'planned')
  const client = await crashDuring('plan', idea, f.root, f.environment())
  // As a container does, it goes on without the program that started it.
  expect(alive(client)).toBe(true)
  expect(left(f)).toHaveLength(1)
  const { result } = await f.invoke(['run', only(f).slug])
  expect(alive(client)).toBe(false)
  expect(result).toMatchObject({
    stop: { reason: 'person', step: 'plan' },
    turns: [
      { step: 'plan', interrupted: true, tokens: 4 },
      { step: 'plan', recorded: ['plan.checked'], environment: PLACE },
    ],
  })
  // The run and not one turn, because nobody knows how far the other one got.
  expect(ends(f)).toContainEqual(expect.objectContaining({ run: only(f).id, turn: '' }))
  expect(left(f)).toEqual([])
})
