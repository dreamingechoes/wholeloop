// A factory whose policy ends at the draft, with a code host whose answers each case writes.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { configureFactory, QUEUE } from '../../measure/smoke/factory.js'
import { watchFixture } from './watch-fixture.js'

/** A comment on the first line of the changed file. */
export const inline = (id: number, login: string, body: string) => ({
  id,
  body,
  path: 'titles.js',
  line: 1,
  created_at: new Date().toISOString(),
  user: { login },
})

const grant = [
  'policy',
  'grant',
  '--without-walls',
  '--until',
  'draft',
  '--points',
  'spec,result',
  '--paths',
  'titles.js,titles.test.js',
]

export async function prepared(...limits: string[]) {
  const f = watchFixture()
  const queue = await configureFactory(f, [QUEUE[0]])
  await f.notifier()
  await f.scripted(...grant, ...limits)
  const file = join(f.project, '..', 'feedback.json')
  f.env.WL_SMOKE_FEEDBACK = file
  const run = () => f.runFor('31')
  return {
    ...f,
    queue,
    run,
    /** What the code host answers from now on. */
    host: (answer: object) => writeFileSync(file, JSON.stringify(answer)),
    pass: async () => JSON.parse(await f.scripted('factory', '--client', 'opencode', '--json')),
    count: (type: string) => f.events(run().slug).filter((event) => event.type === type).length,
    turns: () =>
      readFileSync(f.log, 'utf8')
        .split('\n')
        .filter((line) => line.startsWith('{"step"'))
        .map((line) => JSON.parse(line) as { step: string; prompt: string }),
  }
}
