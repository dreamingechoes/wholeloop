// The situations around a merge, as a whole wl meets them (#688).
import { expect, it } from 'vitest'
import { everything, NO_LATER, play } from './play.js'

const ALL = { task: 't', release: undefined, expose: undefined, learn: undefined }

it.concurrent.each([
  ['whole', 'one draft, merged once'],
  ['killed-merge', 'merged once, and recorded'],
  ['given-away', 'stopped, nothing merged'],
  ['asks-more', 'it stayed a draft'],
  ['checks-fail', 'nothing went further than the draft'],
])('goes as it should: %s', async (id, happened) => {
  expect(await play(id, everything(ALL))).toMatchObject({ passed: true, happened })
})

it.concurrent('puts a change on the integration branch once', async () => {
  const grant = everything({
    ...{ ...NO_LATER, until: 'integrated', integration: 'next' },
    points: ['spec', 'result', 'ready', 'integrate'],
  })
  expect(await play('whole', grant)).toMatchObject({
    passed: true,
    happened: 'one draft, on the integration branch once',
  })
})
