// npm run storm (#797): many tasks go through the real factory while the client, the code host and the queue fail,
// and a number says which ones. What failed is printed with its number and with the shortest storm that fails the same.
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { availableParallelism, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { type Storm, stormOf } from './plan.js'
import { type Broken, broken, type Evidence } from './rules.js'
import { shortest } from './shorten.js'
import { play } from './world.js'

const USAGE =
  'npm run storm -- [--seed <number>] [--seeds <how many>] [--tasks <how many>] [--at-once <projects>] [--keep]'

interface Options {
  atOnce: number
  keep?: boolean
  cli?: string
}

/** All of its projects, several at the same time, and what every one of them left. */
export async function playStorm(storm: Storm, { atOnce, keep, cli }: Options): Promise<Evidence> {
  const program = cli ?? resolve('dist/wl.mjs')
  const waiting = [...storm.queues.entries()]
  const found: Evidence[] = []
  const work = async () => {
    for (let next = waiting.shift(); next; next = waiting.shift()) {
      const [index, queue] = next
      // The records say where a project is without any link, such as /var on macOS.
      const folder = realpathSync(mkdtempSync(join(tmpdir(), 'wl-storm-')))
      try {
        found[index] = await play(folder, queue, program)
      } finally {
        if (keep) console.log(`Project ${index + 1} stays in ${folder}.`)
        else rmSync(folder, { recursive: true, force: true })
      }
    }
  }
  await Promise.all(Array.from({ length: atOnce }, work))
  return {
    tasks: found.flatMap(({ tasks }) => tasks),
    received: found.flatMap(({ received }) => received),
    left: found.flatMap(({ left }) => left),
    unread: found.flatMap(({ unread }) => unread),
  }
}

const number = (text: string, name: string) => {
  const value = Number(text)
  if (Number.isSafeInteger(value) && value > 0) return value
  throw new Error(`--${name} needs a whole number above zero. Usage: ${USAGE}`)
}
const line = ({ rule, task, detail }: Broken) =>
  `- ${rule}${task === undefined ? '' : `, task ${task}`}: ${detail}`

/** How often each end came, which shows at once whether the storm did what it was made for. */
function countOf({ tasks }: Evidence): string {
  const ends = new Map<string, number>()
  for (const { end } of tasks) ends.set(end ?? 'going on', (ends.get(end ?? 'going on') ?? 0) + 1)
  return [...ends].map(([end, count]) => `${count} ${end}`).join(', ')
}

export async function main(args: string[]): Promise<number> {
  const { values } = parseArgs({
    args,
    options: {
      seed: { type: 'string', default: '1' },
      seeds: { type: 'string', default: '1' },
      tasks: { type: 'string', default: '100' },
      'at-once': { type: 'string', default: String(availableParallelism()) },
      keep: { type: 'boolean', default: false },
    },
  })
  if (!existsSync('dist/wl.mjs')) throw new Error('Run npm run build first.')
  const first = number(values.seed, 'seed')
  const tasks = number(values.tasks, 'tasks')
  const options = { atOnce: number(values['at-once'], 'at-once'), keep: values.keep }
  let failed = 0
  for (let seed = first; seed < first + number(values.seeds, 'seeds'); seed += 1) {
    const storm = stormOf(seed, tasks)
    const began = Date.now()
    const evidence = await playStorm(storm, options)
    const wrong = broken(evidence)
    const time = Math.round((Date.now() - began) / 1000)
    // Two storms of a number have the same one, whatever the system is.
    const result = createHash('sha256').update(JSON.stringify(evidence)).digest('hex').slice(0, 8)
    console.log(`Seed ${seed}, ${tasks} tasks: ${countOf(evidence)}. Result ${result} (${time}s).`)
    const [worst] = wrong
    if (!worst) continue
    failed += 1
    console.log(wrong.map(line).join('\n'))
    const fails = async (one: Storm) =>
      broken(await playStorm(one, { ...options, keep: false })).map(({ rule }) => rule)
    const small = await shortest(storm, worst.rule, fails)
    console.log(
      `Run it again with: npm run storm -- --seed ${seed} --tasks ${tasks}\nThe shortest one that breaks "${worst.rule}": ${JSON.stringify(small.queues)}`,
    )
  }
  console.log(failed ? `STORM FAIL (${failed} seeds)` : 'STORM PASS')
  return failed ? 1 : 0
}
