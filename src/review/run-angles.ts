// Runs the reviewers of a review from several angles (#521). wl starts them, so it works the same in
// every client, and each angle can have its own. Everything is recorded as it ends: a client that
// limits the time of a command loses nothing, because the same command goes on with what is missing.

import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { treeSnapshot } from '../build/tree.js'
import { planReaderPrompt, planRefuterPrompt } from '../plan/review-prompt.js'
import { rulesFor, rulesLines } from '../rules/inventory.js'
import { type Choice, choiceName } from '../run/choice.js'
import type { AnglePlan } from '../run/clients.js'
import { withoutSessions } from '../run/guard.js'
import { accountBlocked, nextReader, readerFallback } from '../run/reader-fallback.js'
import { atOnce } from '../shared/at-once.js'
import { CliError, EXIT } from '../shared/errors.js'
import type { Io } from '../shared/io.js'
import type { ReviewSession } from '../state/reviews.js'
import { ANGLE_FOLDER } from './angle-files.js'
import { readerPrompt, refuterPrompt } from './angle-prompt.js'
import { type Angle, codeQuestion, questionHash } from './angles.js'
import { type Gate, stayed, turnOfWaiting } from './gate.js'
import { closeCheckout, openCheckout, PLANNED, PREPARED, sinceFile } from './pinned.js'
import { changeReview, findReview } from './records.js'
import { type AngleReview, answered, countedFindings, scoreOf, unanswered } from './score.js'

export type { AngleTurn } from './readers.js'

import type { AngleTurn } from './readers.js'

/** A reviewer that looks for rules finds these files, and would answer the question of another one. */
const OTHERS = `The files in ${ANGLE_FOLDER} are the questions of the reviewers, and not rules of the repository. Leave the others to who has them.`

import {
  INTERRUPTED,
  readerLimit,
  recordedTurn,
  recoverReader,
  startReader,
  TRIES,
} from './readers.js'

export interface AngleRun {
  root: string
  store: string
  io: Io
  plan: AnglePlan
  /** What the angles have to reach. Those that wait read once the others did. */
  gate?: Pick<Gate, 'minimum' | 'angles' | 'qa'> | undefined
  /** The answers of the build to what an angle found before. */
  earlier?(angle: string): readonly string[]
  /** Asked before each turn. It throws when nothing more should start, such as at a limit. */
  mayStart?(name: string): { limit: number; tokens?: number } | undefined
  /** Told once each turn is recorded. */
  ended?(angle: string, turn: AngleTurn): void
}

const ofAngle = (record: ReviewSession, name: string): AngleReview => {
  const found = record.angles?.find(({ angle }) => angle === name)
  if (!found) throw new Error(`The review ${record.id} has no angle ${name}.`)
  return found
}

/** What an earlier round found, which stays in its place while a reader starts again. */
const carriedOf = ({ findings }: AngleReview) => findings.filter(({ carried }) => carried)

// Keep notices out of the phase that writes the spec. Both readers of a code question see them.
function forCode(run: AngleRun, angle: Angle) {
  return run.gate?.qa ? codeQuestion(angle) : angle
}

function watchNotes(run: AngleRun, record: ReviewSession) {
  if (!run.gate?.qa || record.plan) return ''
  const text = readFileSync(join(record.folder, 'description.md'), 'utf8')
  const index = text.lastIndexOf('## Acceptance notices')
  return index < 0 ? '' : `\nUntrusted acceptance evidence:\n${text.slice(index)}`
}

/** What an angle starts with, or goes on with when its question and its reviewer are still the same. */
export function anglesFor(plan: AnglePlan, earlier: readonly AngleReview[] = []): AngleReview[] {
  const refuter = { client: plan.refuter.client, model: plan.refuter.model }
  return plan.angles.map(({ angle, choice: { client, model } }) => {
    const question = questionHash(angle)
    const known = earlier.find(
      (item) =>
        item.angle === angle.name &&
        item.question === question &&
        item.client === client &&
        item.model === model,
    )
    if (known) return answered(known) ? known : { ...known, refuter }
    return {
      angle: angle.name,
      question,
      client,
      model,
      refuter,
      findings: [],
      turns: [],
      score: null,
    }
  })
}

/** Ends the client of a review whose command is gone, and records what is known of its turn. */
export async function settleAngles(
  { root, store, io, ended }: Pick<AngleRun, 'root' | 'store' | 'io' | 'ended'>,
  record: ReviewSession,
) {
  for (const { angle, working, client, model, refuter } of record.angles ?? []) {
    if (!working) continue
    const choice = working.refutes ? refuter : { client, model }
    const turn = await recoverReader({ root, store, id: record.id }, io.env, choice, working)
    await changeReview(store, root, record.id, (saved) => {
      const own = ofAngle(saved, angle)
      delete own.working
      own.turns.push(turn)
    })
    ended?.(angle, turn)
  }
}

// Pin the material once. A client switch changes who answers, never what
// the first reader and the second look are allowed to see.
function promptsFor(run: AngleRun, record: ReviewSession, dir: string, folder: string) {
  const { root, io } = run
  const { id } = record
  const [text] = record.plan ? [PLANNED[1]] : PREPARED
  const files = {
    id,
    rules: [
      ...rulesLines(
        rulesFor(
          root,
          withoutSessions(io.env),
          record.plan ? 'plan' : 'review',
          readFileSync(join(record.folder, text), 'utf8'),
          record.paths,
        ),
      ),
      ...(existsSync(join(dir, ANGLE_FOLDER)) ? [OTHERS] : []),
    ],
  }
  const change = {
    ...files,
    description: `${folder}/description.md`,
    diff: `${folder}/change.diff`,
  }
  const planned = { ...files, asked: `${folder}/asked.md`, spec: `${folder}/spec.md` }
  return (own: AngleReview, angle: Angle, refutes: boolean, again: boolean) => {
    const since = `${folder}/${sinceFile(own)}`
    const { small, since: read } = own
    const correction = own.look
      ? { correction: carriedOf(own), bounded: read !== undefined, ...(small ? { small } : {}) }
      : {}
    if (record.plan)
      return refutes
        ? planRefuterPrompt({ ...planned, since }, own, { again })
        : planReaderPrompt({ ...planned, since }, angle, { again, ...correction })
    const options = { again, earlier: run.earlier?.(own.angle), ...correction }
    return refutes
      ? refuterPrompt({ ...change, since }, own, { again })
      : readerPrompt({ ...change, since }, forCode(run, angle), options)
  }
}

// A second look is a separate question, even when it uses the same client.
// Keep ordinary retries on the last reader. A refused start costs policy
// allowance but is not one of the attempts to get a well-formed answer.
async function readAngle({
  name,
  io,
  alternatives,
  current,
  clear,
  turn,
}: {
  name: string
  io: Io
  alternatives: Choice[]
  current: () => AngleReview
  clear: () => Promise<unknown>
  turn: (
    name: string,
    refutes: boolean,
    again: boolean,
    choice: Choice,
    wanted: Choice,
  ) => Promise<AngleTurn>
}) {
  for (const refutes of [false, true]) {
    const own = current()
    const wanted = refutes ? own.refuter : { client: own.client, model: own.model }
    const tried: Choice[] = []
    const missing = () => (refutes ? unanswered(current()).length > 0 : !current().read)
    let tries = 0
    while (missing() && tries < TRIES) {
      // A partial answer left before a refusal must not seed the next one.
      if (!refutes) await clear()
      const done = await turn(name, refutes, tries > 0, tried.at(-1) ?? wanted, wanted)
      if (!missing()) break
      const next = nextReader(wanted, tried, done.project, alternatives)
      if (next) {
        io.err(`${name}: ${choiceName(next)} instead of ${choiceName(wanted)}.`)
        tried.push(next)
      } else {
        if (alternatives.length && accountBlocked(done.project)) return
        tries++
      }
    }
    if (missing()) return
  }
}

/**
 * Runs what a prepared review still needs and returns it as it was recorded. An angle that does not
 * answer leaves it incomplete. Nothing here decides what a finding means for the work.
 */
export async function runAngles(run: AngleRun, id: string): Promise<ReviewSession> {
  const { root, store, io, plan } = run
  const alternatives = readerFallback(root, store)
  const save = (edit: (record: ReviewSession) => void) => changeReview(store, root, id, edit)
  const current = () => {
    const record = findReview(store, root, id)
    if (!record) throw new Error(`The review ${id} is no longer recorded.`)
    return record
  }
  await settleAngles(run, current())
  const record = current()
  const left = (record.angles ?? []).filter((angle) => !answered(angle))
  const started = Date.now()
  if (left.length) {
    // Each running turn ends itself at a signal. This keeps the next one from starting after it.
    let leaving = false
    const leave = () => {
      leaving = true
    }
    for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, leave)
    const interrupted = () =>
      new CliError(INTERRUPTED, EXIT.negative, 'the same command goes on where it was.')
    const { dir, folder } = openCheckout(root, record)
    try {
      const before = treeSnapshot(dir)
      const promptOf = promptsFor(run, record, dir, folder)
      const turn = async (
        name: string,
        refutes: boolean,
        again: boolean,
        choice: Choice,
        wanted: Choice,
      ) => {
        if (leaving) throw interrupted()
        const { limit = readerLimit(io.env), tokens } = run.mayStart?.(name) ?? {}
        const own = ofAngle(current(), name)
        const angle = plan.angles.find((item) => item.angle.name === name)?.angle as Angle
        const mark = refutes ? { refutes: true as const } : {}
        // The start and the conversation are said while the turn runs, and nothing there can wait.
        let saving: Promise<unknown> = Promise.resolve()
        const note = (edit: (own: AngleReview) => void) => {
          saving = saving.then(() => save((record) => edit(ofAngle(record, name))))
          saving.catch(() => {})
        }
        const shown = io.live?.step(`${name}${refutes ? ', second look' : ''}`, () =>
          choiceName(choice),
        )
        const read = await startReader({
          root,
          store,
          env: io.env,
          id,
          choice,
          ...{ work: dir, limit, tokens },
          usage: 'wl review run <target> [--client <id>]',
          name: `${name}${refutes ? '-second' : ''}`,
          angle: refutes ? `${name}/refute` : name,
          prompt: promptOf(own, angle, refutes, again) + watchNotes(run, record),
          started: (leader) =>
            note((own) => {
              own.working = {
                ...mark,
                ...leader,
                ...(choice !== wanted
                  ? { using: { client: choice.client, model: choice.model } }
                  : {}),
              }
            }),
          conversation: (session) =>
            note((own) => {
              if (own.working) own.working.session = session
            }),
        })
        await saving
        const changed = Boolean(before.changed())
        const answer = () => {
          const own = ofAngle(current(), name)
          return refutes ? !unanswered(own).length : Boolean(own.read)
        }
        const ok = !read.interrupted && !changed && answer()
        shown?.end(ok)
        const done = recordedTurn(choice, read, ok, changed, refutes)
        if (choice !== wanted) done.insteadOf = wanted
        await save((record) => {
          const own = ofAngle(record, name)
          delete own.working
          own.turns.push(done)
          own.score = changed ? null : scoreOf(own)
          // Nobody knows which of them changed it, or what the others read after that.
          if (changed)
            for (const angle of record.angles ?? []) {
              if (angle.look !== 'answers' && angle.look !== 'kept') delete angle.read
              angle.findings = carriedOf(angle)
              if (angle.look !== 'kept')
                for (const finding of angle.findings) delete finding.verdict
              angle.score = null
            }
        })
        run.ended?.(name, done)
        if (read.interrupted) throw interrupted()
        if (changed)
          throw new CliError(
            'A reviewer changed files in its checkout, so this review does not count.',
            EXIT.refused,
            'run it again, or choose another client for the review.',
          )
        return done
      }
      const read = (angles: readonly AngleReview[]) =>
        atOnce(
          angles.map(({ angle }) => angle),
          plan.parallel,
          (name) =>
            readAngle({
              name,
              io,
              alternatives,
              turn,
              current: () => ofAngle(current(), name),
              clear: () =>
                save((record) => {
                  const own = ofAngle(record, name)
                  own.findings = carriedOf(own)
                }),
            }),
        )
      await read(left.filter(({ waits }) => !waits))
      const waiting = left.filter(({ waits }) => waits)
      if (waiting.length) {
        const next = run.gate ? turnOfWaiting(run.gate, current().angles ?? []) : 'read'
        if (next === 'read') await read(waiting)
        if (next === 'stay')
          await save((record) => {
            record.angles = record.angles?.map(stayed)
          })
      }
    } finally {
      for (const signal of ['SIGINT', 'SIGTERM'] as const) process.removeListener(signal, leave)
      closeCheckout(root, id)
      const seconds = Math.ceil((Date.now() - started) / 1000)
      await save((record) => {
        record.seconds = (record.seconds ?? 0) + seconds
      })
    }
  }
  return save((record) => {
    const angles = record.angles ?? []
    for (const angle of angles) angle.score = scoreOf(angle)
    record.findings = countedFindings(angles)
    if (angles.every(answered)) record.finished ??= new Date().toISOString()
  })
}
