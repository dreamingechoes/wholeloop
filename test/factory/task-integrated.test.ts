// A task that is closed between ready and the integration branch does not reach that branch (#665).
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { QUEUE } from '../../measure/smoke/factory.js'
import { granted } from './held-ready-fixture.js'

const [ITEM] = QUEUE

it('leaves a closed task out of the integration branch until the person goes on', async () => {
  const f = await granted(
    [ITEM],
    ...['--until', 'integrated', '--integration', 'review/queue'],
    ...['--points', 'spec,result,ready,integrate'],
  )
  // The task is read for the draft and for ready. Somebody closes it before the third time.
  const [script, reads] = ['item.mjs', 'reads'].map((name) => join(f.project, '..', name))
  writeFileSync(
    script as string,
    `import { appendFileSync, readFileSync } from 'node:fs'
appendFileSync(${JSON.stringify(reads)}, '.')
const state = readFileSync(${JSON.stringify(reads)}, 'utf8').length > 2 ? 'closed' : 'open'
console.log(JSON.stringify({ ...${JSON.stringify(ITEM)}, state }))
`,
  )
  await f.scripted('config', 'bind', 'tasks.item', 'command', `node ${script}`, '--user')
  await f.grant()
  f.host('pass')
  await f.watch([() => {}, f.stop], { args: ['--interval', '5'] })
  const run = () => f.runFor(String(ITEM.number))
  expect(readFileSync(reads as string, 'utf8')).toHaveLength(3)
  expect(run()).toMatchObject({ ready: expect.anything() })
  expect(run().integrated).toBeUndefined()
  expect(run().factoryStop?.message).toContain('It was closed. It is not in review/queue.')
  expect(f.sent()).toHaveLength(1)
  await f.scripted('answer', run().slug, 'go on')
  await f.watch([() => {}, f.stop], { args: ['--interval', '5'] })
  expect(run().integrated?.branch).toBe('review/queue')
}, 30_000)
