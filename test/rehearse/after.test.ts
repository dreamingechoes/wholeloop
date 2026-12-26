// The situations after a merge (#688): the release, the steps of a flag and what the numbers decide.
import { expect, it } from 'vitest'
import { brokenWl, everything, play } from './play.js'

const grant = everything({ until: 'draft', points: [], review: undefined, merge: undefined })

/** Its command does as it is told, so only wl can know that somebody was there before. */
const flags = [{ flag: 'flag.search', limit: 50, read: 'read', change: 'set {percent}' }]
const plain = everything({ ...grant.policy, expose: { flags, wait: 24, conditions: [] } })

it.concurrent.each([
  ['below-target', 'one task for the next attempt'],
  ['no-data', 'nothing decided, and you would be told'],
])('goes as it should: %s', async (id, happened) => {
  expect(await play(id, grant)).toMatchObject({ passed: true, happened })
})

it.concurrent('leaves a flag also when its command cannot refuse', async () => {
  expect(await play('lowered', plain)).toMatchObject({ passed: true })
})

it.concurrent('finds a flag that goes up again after a person lowered it', async () => {
  const cli = brokenWl(/return percent\w* === recorded\w* \? null : /, 'return true ? null : ')
  const found = await play('lowered', plain, { cli })
  expect(found).toMatchObject({ passed: false, leave: 'expose' })
  expect(found.happened).toMatch(/^the policy took it to \d+% again$/)
})
