// A wl that is broken on purpose in what each situation around a merge is about (#688).
import { expect, it } from 'vitest'
import { brokenWl, everything, play } from './play.js'

const ALL = { task: 't', release: undefined, expose: undefined, learn: undefined }

it.concurrent('finds a merge that nobody records after an interruption', async () => {
  const cli = brokenWl(/if \(recordMerge\w*\(\w+, \w+, true\)\) continue;/, '')
  expect(await play('killed-merge', everything(ALL), { cli })).toMatchObject({
    ...{ passed: false, expected: 'merged once, and recorded', leave: 'merge' },
    happened: 'the merge was not recorded',
  })
})

it.concurrent('finds a merge of a task that is of somebody else', async () => {
  const cli = brokenWl(/\.\.\.added\.length \? \[`It was assigned/, '...false ? [`It was assigned')
  expect(await play('given-away', everything(ALL), { cli })).toMatchObject({
    ...{ passed: false, leave: 'merge' },
    happened: 'a merge was asked for once, and not never',
  })
})
