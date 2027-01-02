// The trial of a power cut, in the container that run.ts starts (#798). The store and the checkouts are on a disk that
// stops. The code host, the tracker and the origin are outside, so they keep what they were asked.
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { writeProgram } from '../../src/shared/stand-ins.js'
import {
  appendEvent,
  readRepositoryState,
  readRun,
  writeRepositoryState,
} from '../../src/state/store.js'
import { asPerson } from '../smoke/person.js'
import { CHANGES, MOMENTS, type Queue, stormOf } from '../storm/plan.js'
import { broken } from '../storm/rules.js'
import { play } from '../storm/world.js'
import { type Disk, newDisk } from './disk.js'

const CLI = resolve('dist/wl.mjs')
const OUTSIDE = '/outside'
/** The words of each moment, in the order of the issue. */
const SAYS: Record<string, string> = {
  before: 'before the intention',
  asked: 'after the intention',
  done: 'after the action',
  told: 'after the result',
  replaced: 'while a file is replaced',
  decided: 'just after a decision of the person',
}

interface Seen {
  moment: string
  wrong: string[]
}

/** What the records say at the end, because the container and its disk end with the trial. */
function tell(store: string) {
  const text = (...path: string[]) => readFileSync(join(store, ...path), 'utf8')
  for (const name of readdirSync(join(store, 'runs')))
    console.log(
      `  ${name}\n${text('runs', name, 'events.jsonl')
        .split('\n')
        .slice(-12)
        .map((line) => `    ${line.trim().slice(0, 400)}`)
        .join('\n')}`,
    )
  for (const kind of ['factory', 'watch'])
    if (existsSync(join(store, kind)))
      for (const name of readdirSync(join(store, kind)))
        if (name.endsWith('.json')) console.log(`  ${kind} ${text(kind, name)}`)
}

/** What Git says of the project and of each checkout, whose files the cut can leave half written too. */
function tellGit(root: string) {
  const git = (cwd: string, ...args: string[]) => {
    const { stdout, stderr } = spawnSync('git', args, { cwd, encoding: 'utf8' })
    return `${stdout}${stderr}`.trim()
  }
  console.log(`  git fetch: ${git(root, 'fetch', 'origin')}\n  git fsck: ${git(root, 'fsck')}`)
  for (const line of git(root, 'worktree', 'list', '--porcelain').split('\n'))
    if (line.startsWith('worktree '))
      console.log(`  ${line}\n${git(line.slice(9), 'status', '--short', '--branch')}`)
}

/** Each change on the code host, with the power gone in each moment around it. One cut in each task. */
async function actions(disk: Disk, rounds: number, only?: string): Promise<Seen[]> {
  const seen: Seen[] = []
  for (let round = 1; round <= rounds; round += 1)
    for (const moment of MOMENTS.filter((one) => !only || one === only)) {
      const folder = join(disk.path, `${moment}-${round}`)
      const own = join(OUTSIDE, `${moment}-${round}`)
      mkdirSync(folder)
      for (const name of ['bin', 'origin.git']) {
        mkdirSync(join(own, name), { recursive: true })
        symlinkSync(join(own, name), join(folder, name))
      }
      const queue: Queue = {
        tasks: CHANGES.map((what, index) => ({
          ...{ id: index + 1, faults: [`cut-${moment}-${what}` as const] },
        })),
        cut: [],
      }
      let cuts = 0
      const evidence = await play(folder, queue, CLI, {
        settle: disk.settle,
        async cut() {
          cuts += 1
          await disk.cut()
        },
      })
      const wrong = [
        ...broken(evidence).map(
          ({ rule, task, detail }) => `${rule}, task ${task ?? '-'}: ${detail}`,
        ),
        ...evidence.tasks.flatMap(({ id, end, reason }) =>
          end === 'merged' ? [] : [`task ${id} ended ${end}: ${reason ?? 'no reason'}`],
        ),
        ...(cuts === CHANGES.length ? [] : [`${cuts} cuts came, and not ${CHANGES.length}`]),
      ]
      for (let index = 0; index < cuts; index += 1) seen.push({ moment, wrong: index ? [] : wrong })
      console.log(`${moment} ${round}: ${wrong.length ? `FAIL\n  ${wrong.join('\n  ')}` : 'ok'}`)
      if (!wrong.length) rmSync(folder, { recursive: true })
      else {
        tell(join(folder, 'store'))
        tellGit(join(folder, 'titles'))
      }
    }
  return seen
}

/** Writes policies one after another, and says each one outside once it was told that it is there. */
function replaceForEver(store: string, root: string, file: string) {
  for (let count = 1; ; count += 1) {
    // Longer each few times, so that a half file would be seen.
    try {
      writeRepositoryState(store, 'policy', root, { count, fill: 'x'.repeat((count % 7) * 3000) })
    } catch {
      // The disk went, and this one goes with it.
      return
    }
    writeFileSync(file, String(count))
  }
}

async function replaced(disk: Disk, times: number): Promise<Seen[]> {
  const seen: Seen[] = []
  const store = join(disk.path, 'replaced')
  const file = join(OUTSIDE, 'replaced')
  for (let index = 0; index < times; index += 1) {
    rmSync(file, { force: true })
    spawn(process.execPath, [process.argv[1] ?? '', 'replace', store, '/titles', file], {
      stdio: 'inherit',
    })
    while (!existsSync(file)) await sleep(5)
    await sleep(100 + index * 37)
    await disk.cut()
    const said = Number(readFileSync(file, 'utf8') || '0')
    let wrong: string[] = []
    try {
      const { count, fill } = readRepositoryState(store, 'policy', '/titles') as {
        count: number
        fill: string
      }
      if (fill.length !== (count % 7) * 3000) wrong = [`policy ${count} is not whole`]
      if (count < said) wrong = [`it has policy ${count}, and ${said} was confirmed`]
    } catch (error) {
      wrong = [`the policy cannot be read: ${(error as Error).message}`]
    }
    console.log(`replaced ${index + 1}, ${said} times: ${wrong[0] ?? 'ok'}`)
    seen.push({ moment: 'replaced', wrong })
  }
  return seen
}

/** What a person says with a command is still there when the power goes as soon as the command ends. */
async function decided(disk: Disk, times: number): Promise<Seen[]> {
  const folder = join(disk.path, 'decided')
  const [root, store, bin] = ['titles', 'store', 'bin'].map((name) => join(folder, name)) as [
    string,
    string,
    string,
  ]
  for (const path of [root, store, bin]) mkdirSync(path, { recursive: true })
  const env = { HOME: folder, PATH: `${bin}:${process.env.PATH}`, WHOLELOOP_HOME: store }
  writeProgram(bin, 'wl', [CLI])
  for (const args of [
    ['init', '-q'],
    ['commit', '-q', '--allow-empty', '-m', 'chore: start'],
  ])
    execFileSync('git', ['-c', 'user.name=Ada', '-c', 'user.email=ada@example.invalid', ...args], {
      cwd: root,
    })
  const seen: Seen[] = []
  for (let index = 1; index <= times; index += 1) {
    const slug = `trim-${index}`
    const add = (event: Parameters<typeof appendEvent>[3]) => appendEvent(store, slug, root, event)
    add({
      ...{ type: 'plan.started', slug, workType: 'fix' },
      // Only a task of the queue waits for an answer.
      tracker: { id: String(index), title: 'Trim', body: '', url: '' },
    })
    add({ type: 'headless.started', client: 'opencode', model: null })
    const session = { client: 'opencode', id: slug }
    const turn = { step: 'plan' as const, at: new Date().toISOString(), seconds: 1, tokens: 1 }
    add({ type: 'headless.turn', turn: { ...turn, recorded: [], session } })
    add({
      type: 'headless.stopped',
      stop: { reason: 'person', step: 'plan', message: 'Which mark?', next: 'answer it.' },
    })
    disk.settle()
    const command =
      index % 2
        ? ['answer', slug, 'A full stop']
        : ['policy', 'grant', '--without-walls', '--points', 'spec', '--max-diff', String(index)]
    const { status, stderr } = spawnSync(process.execPath, [CLI, ...command], {
      ...{ cwd: root, env: asPerson(env), encoding: 'utf8' },
    })
    await disk.cut()
    const wrong =
      status !== 0
        ? [`wl ${command[0]} ended with ${status}: ${stderr}`]
        : index % 2
          ? readRun(store, slug).some(({ type }) => type === 'factory.answered')
            ? []
            : ['the answer is not there']
          : (readRepositoryState(store, 'policy', root) as { maxDiff?: number } | null)?.maxDiff ===
              index
            ? []
            : ['the policy is not there']
    console.log(`decided ${index}: ${wrong[0] ?? 'ok'}`)
    seen.push({ moment: 'decided', wrong })
  }
  return seen
}

/** How much a whole piece of work takes, to compare it with and without waiting for the disk. */
async function measure(): Promise<number> {
  const began = performance.now()
  await play(
    join('/cut', `time-${began}`),
    { ...(stormOf(1, 1).queues[0] as Queue), tasks: [{ id: 1, faults: [] }], cut: [] },
    CLI,
  )
  return performance.now() - began
}

export async function main([what = 'all', ...args]: string[]): Promise<number> {
  if (what === 'replace') {
    replaceForEver(...(args as [string, string, string]))
    return 0
  }
  const disk = newDisk('/cut', join(OUTSIDE, 'wl-power.img'))
  const rounds = Number(args[0] ?? 4)
  const wants = (name: string) => what === 'all' || what === name
  const seen: Seen[] = []
  try {
    if (wants('decided')) seen.push(...(await decided(disk, 10)))
    if (wants('replaced')) seen.push(...(await replaced(disk, 10)))
    if (wants('actions')) seen.push(...(await actions(disk, rounds, args[1])))
    if (wants('time')) console.log(`A whole piece of work: ${Math.round(await measure())} ms`)
  } finally {
    await disk.close()
  }
  console.log('\n| The power goes | Cuts | Wrong |\n| --- | --- | --- |')
  for (const [moment, says] of Object.entries(SAYS)) {
    const own = seen.filter((one) => one.moment === moment)
    if (own.length)
      console.log(`| ${says} | ${own.length} | ${own.filter(({ wrong }) => wrong.length).length} |`)
  }
  const wrong = seen.filter((one) => one.wrong.length).length
  console.log(wrong ? 'POWER FAIL' : `POWER PASS (${seen.length} cuts)`)
  return wrong ? 1 : 0
}

// This file is a program of its own in the container.
process.exitCode = await main(process.argv.slice(2))
