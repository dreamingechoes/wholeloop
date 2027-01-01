// A draft must stay a draft when permission, review or checks prevent a merge.
import { expect, it } from 'vitest'
import { everything, play } from './play.js'

const ALL = { task: 't', release: undefined, expose: undefined, learn: undefined }

it.concurrent.each([
  ['given-away', 'stopped, nothing merged'],
  ['asks-more', 'it stayed a draft'],
  ['checks-fail', 'nothing went further than the draft'],
])('goes as it should: %s', async (id, happened) => {
  expect(await play(id, everything(ALL))).toMatchObject({ passed: true, happened })
})
