// The state of a run is read area by area, and every type of event belongs to one of them.
import { expect, it } from 'vitest'
import type { Reducers } from '../../src/state/areas/area.js'
import type { RunEvent } from '../../src/state/events.js'
import { projectRun } from '../../src/state/project.js'
import { example } from '../helpers/recorded.js'

it('fails the types when an area leaves one of its events out', () => {
  const takesAll = {} as Reducers
  const { 'plan.approved': _left, ...others } = takesAll
  // @ts-expect-error A type of event without an area cannot be read, so this must not compile.
  const incomplete: Reducers = others
  expect(incomplete).toEqual({})
})

it('goes on past an event of a later version', () => {
  const later = { ...example('plan.started'), type: 'plan.invented' } as unknown as RunEvent
  const events = [example('plan.started'), later, example('plan.approved')]
  expect(projectRun(events)).toMatchObject({ phase: 'approved', specHash: 'old' })
})
