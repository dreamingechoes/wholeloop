// A check that the host lists after the others (#705), and a wl that is broken on purpose in what it has to
// do about it. A merge has more situations, and each of these takes several passes.
import { expect, it } from 'vitest'
import { brokenWl, everything, play } from './play.js'

const ALL = { task: 't', release: undefined, expose: undefined, learn: undefined }

it.concurrent.each([
  ['late-check', 'nothing merged'],
  ['late-failure', 'you would be told'],
])('goes as it should: %s', async (id, happened) => {
  expect(await play(id, everything(ALL))).toMatchObject({ passed: true, happened })
})

it.concurrent('finds a merge that did not wait for a check that comes late', async () => {
  const cli = brokenWl(/if \(early\) return \{ is: "waits", why: early \};/, '')
  expect(await play('late-check', everything(ALL), { cli })).toMatchObject({
    ...{ passed: false, leave: 'merge' },
    happened: 'a merge was asked for once, and not never',
  })
})

it.concurrent('finds a merge that nobody looks at after its checks passed', async () => {
  const cli = brokenWl(
    /const late = Boolean\(merge && watchedStill\w*\([^;]*\)\);/,
    'const late = false;',
  )
  expect(await play('late-failure', everything(ALL), { cli })).toMatchObject({
    ...{ passed: false, leave: 'merge' },
    happened: 'nobody was told',
  })
})
