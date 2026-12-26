// A tracker that is a file and a number that each case sets, for a policy that goes on after a release.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { QUEUE } from '../../measure/smoke/factory.js'
import { merging } from './merge-fixture.js'

export const DAY = 24 * 60
export const LEARN = [
  ...['--until', 'learned', '--points', 'spec,result,ready,merge,release,learn'],
  ...['--expires', '30'],
]
const measured = {
  ...QUEUE[0],
  body: `${QUEUE[0].body}
## Measurement plan
| Metric | Kind | Baseline | Target | Source | Window | Closing rule |
| --- | --- | --- | --- | --- | --- | --- |
| signups | adoption | unverified — before launch | at least 5 | metric.signups | one day | close after a day |

Checkpoints: D+1
`,
}
/** Makes a task once for each key, and moves it, as the commands of a team would. */
const TRACKER = `import { readFileSync, writeFileSync } from 'node:fs'
const { WL_SMOKE_TASKS: file, ...env } = process.env
const tasks = JSON.parse(readFileSync(file, 'utf8'))
if (process.argv[2] === 'move') {
  const task = tasks.find(({ url, number }) => [url, String(number)].includes(env.WHOLELOOP_TASK_ID))
  task.labels.push(env.WHOLELOOP_TASK_TO)
} else {
  const key = env.WHOLELOOP_TASK_KEY
  let task = tasks.find((item) => item.key === key)
  if (!task) {
    const [title, , ...body] = readFileSync(env.WHOLELOOP_TASK_FILE, 'utf8').split('\\n')
    const number = Math.max(...tasks.map((item) => item.number)) + 1
    const url = 'https://github.com/example/fixture/issues/' + number
    task = { number, title: title.slice(2), body: body.join('\\n'), url, labels: [], key }
    tasks.push(task)
  }
  console.log(task.url)
}
writeFileSync(file, JSON.stringify(tasks))
`

export async function measuring(...policy: string[]) {
  const f = await merging([measured], ...LEARN, ...policy)
  const tasks = f.env.WL_SMOKE_TASKS as string
  const script = join(f.project, '..', 'tracker.mjs')
  const number = join(f.project, '..', 'signups')
  writeFileSync(script, TRACKER)
  const signups = (text: string) => writeFileSync(number, text)
  signups('2')
  for (const [point, command] of [
    ['tasks.track', `node ${script}`],
    ['tasks.move', `node ${script} move`],
    ['metric.signups', `cat ${number}`],
  ] as const)
    await f.scripted('config', 'bind', point, 'command', command, '--user')
  await f.scripted('config', 'set', 'queue-states', 'queued=wl-autonomous', '--user')
  // How a review goes has its own cases, and here two changes are built and reviewed one after the other.
  await f.scripted('config', 'set', 'review-angles', 'tests', '--user')
  await f.grant()
  return {
    ...f,
    signups,
    tasks: (): { number: number; title: string; body: string; labels: string[] }[] =>
      JSON.parse(readFileSync(tasks, 'utf8')),
  }
}
