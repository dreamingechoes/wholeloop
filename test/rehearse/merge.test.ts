// The situations around a merge (#688), and a wl that is broken on purpose in what each one is about.
import { expect, it } from 'vitest'
import { brokenWl, everything, NO_LATER, play } from './play.js'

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

it.concurrent('finds a merge that nobody records after an interruption', async () => {
  const cli = brokenWl(/if \(recordMerge\w*\(\w+, \w+\)\) continue;/, '')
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
