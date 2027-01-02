// What a trial is, written before it starts, so that no task can leave the count (#795).
import { existsSync, readFileSync } from 'node:fs'
import { hostname } from 'node:os'
import { basename, join } from 'node:path'
import { account } from '../../src/shared/account.js'

export interface Trial {
  /** The first and the last moment that count. Without the last one, it goes on. */
  from: string
  until?: string
  /** Minutes between two samples. */
  every: number
  repositories: { root: string; class: string; tasks: { id: string; class: string }[] }[]
}

export const FILES = {
  trial: 'trial.json',
  samples: 'samples.jsonl',
  host: 'host.json',
  notes: 'notes.txt',
}

const moment = (value: unknown) => typeof value === 'string' && !Number.isNaN(Date.parse(value))

/** The trial of a folder. It refuses one where a task could be counted twice, or not at all. */
export function readTrial(folder: string): Trial {
  const file = join(folder, FILES.trial)
  const trial = JSON.parse(readFileSync(file, 'utf8')) as Trial
  const tasks = (trial.repositories ?? []).flatMap(({ root, tasks }) =>
    (tasks ?? []).map(({ id }) => `${root} ${id}`),
  )
  const problem =
    (!moment(trial.from) && '“from” has to be a moment, such as 2027-03-01T20:00:00Z.') ||
    (trial.until !== undefined && !moment(trial.until) && '“until” has to be a moment.') ||
    (!(trial.every > 0) && '“every” has to be the minutes between two samples.') ||
    (!tasks.length && 'It has no tasks.') ||
    (new Set(tasks).size !== tasks.length && 'A task is there twice.')
  if (problem) throw new Error(`${file}: ${problem}`)
  return trial
}

/** The lines of a file that can still be growing. One that was cut short counts as lost. */
export function linesOf<T>(file: string): { found: T[]; lost: number } {
  if (!existsSync(file)) return { found: [], lost: 0 }
  const lines = readFileSync(file, 'utf8').split('\n').filter(Boolean)
  const found = lines.flatMap((line) => {
    try {
      return [JSON.parse(line) as T]
    } catch {
      return []
    }
  })
  return { found, lost: lines.length - found.length }
}

/** A, B, …, Z, AA. */
export const letter = (index: number): string =>
  (index >= 26 ? letter(Math.floor(index / 26) - 1) : '') + String.fromCharCode(65 + (index % 26))

/** The name that the tables give to each repository and each task, in the order of the trial. */
export const lettersOf = ({ repositories }: Trial) =>
  repositories.map(({ root, class: kind, tasks }, index) => ({
    ...{ root, class: kind, letter: letter(index) },
    tasks: tasks.map((task, at) => ({ ...task, name: `${letter(index)}${at + 1}` })),
  }))

/** What belongs to this computer and to who uses it, and can be in any text. */
export const ownNames = (env: NodeJS.ProcessEnv): string[] =>
  [hostname(), hostname().split('.')[0] ?? '', account().name ?? '', env.HOME ?? ''].filter(Boolean)

/**
 * Stops a text with a real name in it. Short names and numbers are left out, because they are in any text and say
 * nothing by themselves.
 */
export function requireNoNames(text: string, names: readonly string[]): void {
  const all = new Set(names.flatMap((name) => [name, basename(name)]))
  const count = [...all].filter(
    (name) =>
      name.length > 3 && !/^[\d\W]+$/.test(name) && text.toLowerCase().includes(name.toLowerCase()),
  ).length
  if (count)
    throw new Error(
      `The tables have ${count} real ${count === 1 ? 'name' : 'names'}, so they were not written. Look at ${FILES.notes}.`,
    )
}
