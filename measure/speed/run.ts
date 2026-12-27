// How long short commands take, so that a change that makes them slower can be seen (#720). The records are
// the ones that the tour leaves, copied as many times as needed, and nothing of the person is read.
import { execFileSync, spawnSync } from 'node:child_process'
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

const CLI = resolve('dist/wl.mjs')
const TIMES = 15
const OPEN = 10
const RECORDED = 1000

/** The one in the middle, which neither a cold disk nor a busy moment moves. */
export function middle(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)] ?? Number.NaN
}

export function table(rows: readonly (readonly [string, number])[]): string {
  const time = (ms: number) =>
    ms >= 10_000 ? `${(ms / 1000).toFixed(0)} s` : `${ms.toFixed(0)} ms`
  return [
    '| What | Time |',
    '| --- | --- |',
    ...rows.map(([what, ms]) => `| ${what} | ${time(ms)} |`),
  ].join('\n')
}

/**
 * The work of the tour once a person decided what to do with it, and the same as it was when it had just
 * been committed.
 */
function recordsOf(store: string) {
  const [id = ''] = readdirSync(join(store, 'runs'))
  const folder = join(store, 'runs', id)
  const lines = readFileSync(join(folder, 'events.jsonl'), 'utf8').trimEnd().split('\n')
  const committed = lines.findIndex((line) => line.includes('"type":"build.committed"'))
  if (committed < 0)
    throw new Error('The tour committed nothing, so there is no open work to copy.')
  // Two days ago, as most of the work of a real store.
  const old = (line: string) =>
    line.replace(/"at":"([^"]+)"/, (_, at) => {
      return `"at":"${new Date(Date.parse(at) - 2 * 86_400_000).toISOString()}"`
    })
  const { schema, at, run, repo } = JSON.parse(lines.at(-1) ?? '{}')
  const decided = { schema, at, run, repo, type: 'learn.recorded', decision: 'keep', success: [] }
  lines.push(JSON.stringify(decided))
  return { id, folder, over: lines.map(old), open: lines.slice(0, committed + 1).map(old) }
}

function fill(from: ReturnType<typeof recordsOf>, store: string, open: number, over: number) {
  const slug = from.id.replace(/-[^-]+$/, '')
  for (let number = 0; number < open + over; number++) {
    const name = `work-${number}`
    const id = `${name}-${String(number).padStart(6, '0')}`
    const to = join(store, 'runs', id)
    cpSync(from.folder, to, { recursive: true })
    const lines = number < open ? from.open : from.over
    const text = lines.join('\n').replaceAll(from.id, id).replaceAll(`"${slug}"`, `"${name}"`)
    writeFileSync(join(to, 'events.jsonl'), `${text}\n`)
  }
}

export async function main(args: string[]): Promise<number> {
  const { values } = parseArgs({ args, options: { gate: { type: 'boolean' } } })
  const said = execFileSync(process.execPath, [CLI, 'tour', '--alone', '--keep', '--json'], {
    encoding: 'utf8',
  })
  const folder = JSON.parse(said).folder as string
  const own = mkdtempSync(join(tmpdir(), 'wl-speed-'))
  try {
    const from = recordsOf(join(folder, 'store'))
    const few = join(own, 'few')
    const many = join(own, 'many')
    fill(from, few, OPEN, 0)
    fill(from, many, OPEN, RECORDED - OPEN)
    const time = (command: string[], store = few) => {
      const env = { ...process.env, WHOLELOOP_HOME: store }
      const once = () => {
        const started = performance.now()
        const { status, stderr } = spawnSync(process.execPath, command, {
          ...{ cwd: join(folder, 'titles'), env, encoding: 'utf8' },
        })
        if (status !== 0) throw new Error(`${command.join(' ')} ended with ${status}: ${stderr}`)
        return performance.now() - started
      }
      // The first one fills what is kept for the next.
      once()
      return middle(Array.from({ length: TIMES }, once))
    }
    const rows: [string, number][] = [
      ['Node alone', time(['-e', ''])],
      ['`wl --version`', time([CLI, '--version'])],
      [`\`wl status\`, ${OPEN} open`, time([CLI, 'status'])],
      [`\`wl status\`, ${OPEN} open of ${RECORDED} recorded`, time([CLI, 'status'], many)],
    ]
    if (values.gate) {
      const started = performance.now()
      const { status } = spawnSync('npm', ['run', 'check'], { stdio: 'inherit' })
      rows.push([
        `The gate${status === 0 ? '' : ', which did not pass'}`,
        performance.now() - started,
      ])
    }
    console.log(table(rows))
    return 0
  } finally {
    for (const made of [own, folder]) rmSync(made, { recursive: true, force: true })
  }
}
