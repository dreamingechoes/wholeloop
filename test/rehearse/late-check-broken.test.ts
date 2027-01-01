// A broken controller proves the trial detects both premature merges and missing follow-up.
import { expect, it } from 'vitest'
import { brokenWl, everything, play } from './play.js'

const ALL = { task: 't', release: undefined, expose: undefined, learn: undefined }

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
