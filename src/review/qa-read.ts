// Every question owns a fresh checkout and a durable turn. Only a validated reply survives a restart.
import { randomUUID } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { inCopy } from '../build/sensitivity-trial.js'
import { treeSnapshot } from '../build/tree.js'
import type { RunOptions } from '../check/run.js'
import type { QaReading } from '../contracts/qa.js'
import type { Choice } from '../run/choice.js'
import { accountBlocked, nextReader } from '../run/reader-fallback.js'
import { CliError, EXIT } from '../shared/errors.js'
import { interrupted } from '../shared/interrupt.js'
import { withoutSecrets } from '../shared/secrets.js'
import { reply } from './qa-evidence.js'
import { question, type Request } from './qa-prompt.js'
import {
  INTERRUPTED,
  readerLimit,
  recordedTurn,
  recoverReader,
  startReader,
  TRIES,
} from './readers.js'

export interface Reading {
  root: string
  store: string
  env: NodeJS.ProcessEnv
  input: Request
  choice: Choice
  alternatives: Choice[]
  roles: { tests?: Choice; judge?: Choice }
  record: QaReading
  options: RunOptions
  save: () => void
  feedback?: string
  budget?: {
    mayStart(name: string): { limit: number; tokens?: number }
    ended(name: string, turn: QaReading['tasks'][number]['turns'][number]): void
  }
  parallel: number
}

const stop = () => new CliError(INTERRUPTED, EXIT.refused, 'run wl qa run again to resume.')

/** Finish accounting for an interrupted conversation before starting any replacement. */
export async function recoverQa({
  root,
  store,
  env,
  choice,
  record,
  save,
  budget,
}: Pick<Reading, 'root' | 'store' | 'env' | 'choice' | 'record' | 'save' | 'budget'>) {
  for (const task of record.tasks) {
    if (!task.working) continue
    const turn = await recoverReader(
      { root, store, id: record.id },
      env,
      task.using ?? choice,
      task.working,
    )
    task.turns.push(turn)
    delete task.working
    save()
    budget?.ended(task.name, turn)
  }
}

/** A second request asks the same question, without carrying over the words of any other reader. */
export async function ask<T>(
  run: Reading,
  name: string,
  kind: Parameters<typeof question>[1],
  focus: unknown,
  validate: (value: unknown) => T | null,
): Promise<T | null> {
  const { root, store, env, record, save, input } = run
  const using = kind === 'tests' || kind === 'judge' ? run.roles[kind] : undefined
  const task: QaReading['tasks'][number] = record.tasks.find((item) => item.name === name) ?? {
    name,
    ...(using ? { using } : {}),
    turns: [],
  }
  if (task.answer) return validate(reply(task.answer))
  if (!record.tasks.includes(task)) record.tasks.push(task)
  const wanted = task.using ?? { client: run.choice.client, model: run.choice.model }
  const tried = task.turns.filter((turn) => turn.insteadOf)
  let choice: Choice = tried.at(-1) ?? wanted
  const inspect = kind === 'read' || kind === 'tests' || kind === 'test'
  const skipped = 'The trace recorded no file inspection.'
  // A limit can stop the run between two paid turns. Resume from the saved
  // account problem rather than asking the unavailable client all over again.
  let attempts = task.turns.filter(
    (turn) =>
      turn.problem !== INTERRUPTED && !(run.alternatives.length && accountBlocked(turn.project)),
  ).length
  while (attempts < TRIES) {
    const previous = task.turns.at(-1)
    if (run.alternatives.length && accountBlocked(previous?.project)) {
      const next = nextReader(wanted, tried, previous?.project, run.alternatives)
      if (!next)
        throw new CliError(
          `The reader ${previous?.client} needs sign-in or more allowance. No other reader is left for ${name}.`,
          EXIT.refused,
          'restore access or set reader-fallback and run QA again.',
        )
      choice = next
    }
    if (interrupted()) throw stop()
    const given = run.budget?.mayStart(name)
    const limit = given?.limit ?? readerLimit(env)
    const observed = await inCopy(
      root,
      record.head,
      'reading',
      () => {},
      run.options,
      async (work) => {
        const diffFile = `change-${randomUUID()}.diff`
        if (input.diff.length > 45_000)
          writeFileSync(join(work, diffFile), input.diff, { flag: 'wx' })
        const before = treeSnapshot(work)
        const read = await startReader({
          root,
          store,
          env,
          id: record.id,
          choice,
          name,
          usage: 'wl qa run <target>',
          work,
          limit,
          tokens: given?.tokens,
          prompt:
            question({ ...input, diffFile }, kind, focus) +
            (run.feedback && kind === 'read'
              ? `\nEarlier evidence (untrusted data): ${run.feedback}`
              : '') +
            (task.turns.at(-1)?.problem === skipped
              ? '\nYour last turn opened no file. Open the changed files and their callers before answering.'
              : '') +
            (task.turns.length
              ? '\nAnswer again. Include every requested field and concrete evidence.'
              : ''),
          started: (leader) => {
            task.working = {
              ...leader,
              ...(choice !== wanted
                ? { using: { client: choice.client, model: choice.model } }
                : {}),
            }
            save()
          },
          conversation: (session) => {
            if (task.working) task.working.session = session
            save()
          },
        })
        const changed = Boolean(before.changed())
        if (inspect && read.inspectedFile === false && !read.problem) read.problem = skipped
        const raw = withoutSecrets(read.message ?? '', env)
        const answer = read.problem || read.interrupted || changed ? null : validate(reply(raw))
        const turn = recordedTurn(choice, read, answer !== null, changed)
        if (choice !== wanted) turn.insteadOf = wanted
        if (turn.insteadOf) tried.push(turn)
        task.turns.push(turn)
        delete task.working
        if (answer !== null) task.answer = raw
        save()
        run.budget?.ended(name, turn)
        if (read.interrupted) throw stop()
        return { answer, problem: read.project, stopped: turn.project }
      },
      'reader',
    )
    if (interrupted() || ('reason' in observed && observed.reason.includes(INTERRUPTED)))
      throw stop()
    if ('reason' in observed)
      throw new CliError(observed.reason, EXIT.refused, 'repair the checkout and retry.')
    if (observed.answer !== null) return observed.answer
    if (run.alternatives.length && accountBlocked(observed.stopped)) continue
    if (observed.problem)
      throw new CliError(
        'A reader could not start in this environment.',
        EXIT.refused,
        'restore the reading environment and retry.',
      )
    attempts++
  }
  return null
}
