// A check that the host lists after the others (#705), and a wl that is broken on purpose in what it has to
// do about it. A merge has more situations, and each of these takes several passes.
import { expect, it } from 'vitest'
import { everything, play } from './play.js'

const ALL = { task: 't', release: undefined, expose: undefined, learn: undefined }

it.concurrent.each([
  ['late-check', 'nothing merged'],
  ['late-failure', 'you would be told'],
])('goes as it should: %s', async (id, happened) => {
  expect(await play(id, everything(ALL))).toMatchObject({ passed: true, happened })
})
