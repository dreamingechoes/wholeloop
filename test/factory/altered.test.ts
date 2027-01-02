// With nobody there, a change that alters its own checks waits for the person at each point where the policy
// would decide, unless they allowed that by its name (#664).
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { READY } from './held-ready-fixture.js'
import { MERGE, merging } from './merge-fixture.js'

const PATHS = ['--paths', 'titles.js,titles.test.js,verify.js']
const GRANT = [
  'policy',
  'grant',
  '--without-walls',
  '--review',
  'angles',
  '--runs',
  '4',
  '--hours',
  '1,2',
  ...PATHS,
]
const LINE = 'verify.js: a check runs it (test)'

/** The check of the project is a script of its own, and the change replaces it too. */
async function altering(...policy: string[]) {
  const f = await merging(undefined, ...PATHS, ...policy)
  writeFileSync(join(f.project, 'verify.js'), "require('./titles.test.js')\n")
  const file = join(f.project, '.wholeloop', 'config.json')
  const config = JSON.parse(readFileSync(file, 'utf8'))
  config.checks = [{ name: 'test', command: 'node verify.js' }]
  writeFileSync(file, JSON.stringify(config))
  f.saveSetup()
  f.env.WHOLELOOP_TEST_RUN_ALSO = JSON.stringify({
    'verify.js': "require('./titles.test.js') // another way\n",
  })
  const told = () => f.sent().filter((text) => JSON.stringify(text).includes('alters how'))
  return { ...f, told }
}

it.concurrent('leaves its draft for the person, tells them once, and goes on after their review', async () => {
  const f = await altering()
  await f.watch([() => {}, () => {}, f.stop], { args: ['--interval', '5'] })
  expect(f.run().ready).toBeFalsy()
  expect(f.run().headless?.stop?.message).toContain(LINE)
  expect(f.told()).toHaveLength(1)
  await f.scripted('policy', 'review', f.run().slug)
  await f.pass()
  await f.pass()
  expect(f.asked()).toHaveLength(1)
})

it.concurrent('goes on when the grant says so, and stops at ready and at the merge when it no longer does', async () => {
  const f = await altering('--check-changes')
  f.host({ checks: ['pending'] })
  await f.pass()
  // The reviewers are told how it is checked, and the pull request says who accepted it.
  expect(readFileSync(f.log, 'utf8')).toContain('## How the change is checked')
  const number = Number(f.run().pr?.number)
  expect(f.pull(number).body).toContain(
    `### How it is checked\nThis change alters how it is checked:\n- ${LINE}`,
  )
  await f.scripted(...GRANT, ...READY)
  f.host({ checks: ['pass'] })
  await f.pass()
  await f.pass()
  expect(f.run().ready).toBeFalsy()
  expect(f.told()).toHaveLength(1)
  await f.scripted(...GRANT, ...READY, '--check-changes')
  await f.pass()
  expect(f.run().ready).toBeTruthy()
  expect(f.pull(number).body).toContain(
    `The policy accepted that the change alters how it is checked: ${LINE}.`,
  )
  await f.scripted(...GRANT, ...MERGE)
  await f.pass()
  await f.pass()
  expect(f.asked()).toEqual([])
  expect(f.stopped()).toContain(LINE)
  expect(f.told()).toHaveLength(2)
  await f.scripted(...GRANT, ...MERGE, '--check-changes')
  await f.pass()
  expect(f.asked()).toHaveLength(1)
})
