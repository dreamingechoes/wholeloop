// Runs the reviewers of a review from several angles (#521). wl starts them, so it works the same in
// every client, and each angle can have its own. Everything is recorded as it ends: a client that
// limits the time of a command loses nothing, because the same command goes on with what is missing.

import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { sessionEntries } from '../agent/records.js'
import { endLeftovers } from '../agent/turn.js'
import { treeSnapshot } from '../build/tree.js'
import type { angleTurn } from '../contracts/review.js'
import type { Value } from '../contracts/schema.js'
import { planReaderPrompt, planRefuterPrompt } from '../plan/review-prompt.js'
import { rulesFor, rulesLines } from '../rules/inventory.js'
import { choiceName } from '../run/choice.js'
import { type AnglePlan, clientAdapter } from '../run/clients.js'
import { ANGLE, CHECK, STEP, withoutSessions } from '../run/guard.js'
import { readOnlyTurn } from '../run/reader.js'
import { atOnce } from '../shared/at-once.js'
import { patience } from '../shared/clock.js'
import { CliError, EXIT } from '../shared/errors.js'
import { HEADLESS } from '../shared/headless.js'
import type { Io } from '../shared/io.js'
import { stopGroup } from '../shared/processes.js'
import type { ReviewSession } from '../state/reviews.js'
import { ANGLE_FOLDER } from './angle-files.js'
import { readerPrompt, refuterPrompt } from './angle-prompt.js'
import { type Angle, questionHash } from './angles.js'
import { type Gate, stayed, turnOfWaiting } from './gate.js'
import { closeCheckout, openCheckout, PLANNED, PREPARED, sinceFile } from './pinned.js'
import { changeReview, findReview } from './records.js'
import { type AngleReview, answered, countedFindings, scoreOf, unanswered } from './score.js'

export type AngleTurn = Value<typeof angleTurn>
/** One turn reads one change. What it did not record by then counts as no answer. */
const LIMIT_MS = 10 * 60 * 1000
/** A model that ends without an answer usually gives one the second time. A third costs more than it finds. */
const TRIES = 2
/** A reviewer that looks for rules finds these files, and would answer the question of another one. */
const OTHERS = `The files in ${ANGLE_FOLDER} are the questions of the reviewers, and not rules of the repository. Leave the others to who has them.`
const INTERRUPTED = 'The review was interrupted.'

export interface AngleRun {
  root: string
  store: string
  io: Io
  plan: AnglePlan
  /** What the angles have to reach. Those that wait read once the others did. */
  gate?: Pick<Gate, 'minimum' | 'angles'> | undefined
  /** The answers of the build to what an angle found before. */
  earlier?(angle: string): readonly string[]
  /** Asked before each turn. It throws when nothing more should start, such as at a limit. */
  mayStart?(): { limit: number } | undefined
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
    if (!(await stopGroup(working)))
      throw new CliError(
        `The client of an interrupted review may still be running (process ${working.pid}).`,
        EXIT.refused,
        'make sure that it has ended, then run the review again.',
      )
    await endLeftovers(root, store, record.id, io.env)
    const from = Date.parse(working.at)
    const choice = working.refutes ? refuter : { client, model }
    const env = withoutSessions(io.env)
    const entries = working.session
      ? sessionEntries(choice.client, working.session, {
          home: env.HOME || homedir(),
          env,
          root,
        })
      : null
    const used = entries?.filter(({ usage, at }) => usage && Date.parse(at) >= from)
    const last = Math.max(from, ...(used ?? []).map(({ at }) => Date.parse(at)))
    const turn: AngleTurn = {
      ...(working.refutes ? { refutes: true as const } : {}),
      client: choice.client,
      model: choice.model,
      at: working.at,
      seconds: Math.max(1, Math.ceil((last - from) / 1000)),
      tokens: used?.length ? used.reduce((sum, { usage }) => sum + (usage?.output ?? 0), 0) : null,
      ...(working.session ? { session: { client: choice.client, id: working.session } } : {}),
      problem: INTERRUPTED,
    }
    await changeReview(store, root, record.id, (saved) => {
      const own = ofAngle(saved, angle)
      delete own.working
      own.turns.push(turn)
    })
    ended?.(angle, turn)
  }
}

/**
 * Runs what a prepared review still needs and returns it as it was recorded. An angle that does not
 * answer leaves it incomplete. Nothing here decides what a finding means for the work.
 */
export async function runAngles(run: AngleRun, id: string): Promise<ReviewSession> {
  const { root, store, io, plan } = run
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
      const promptOf = (own: AngleReview, angle: Angle, refutes: boolean, again: boolean) => {
        const since = `${folder}/${sinceFile(own)}`
        const { small, since: read } = own
        const correction = own.look
          ? { correction: carriedOf(own), bounded: read !== undefined, ...(small ? { small } : {}) }
          : {}
        if (record.plan)
          return refutes
            ? planRefuterPrompt({ ...planned, since }, own, { again })
            : planReaderPrompt({ ...planned, since }, angle, { again, ...correction })
        return refutes
          ? refuterPrompt({ ...change, since }, own, { again })
          : readerPrompt({ ...change, since }, angle, {
              again,
              earlier: run.earlier?.(own.angle),
              ...correction,
            })
      }
      const turn = async (name: string, refutes: boolean, again: boolean) => {
        if (leaving) throw interrupted()
        const limit = run.mayStart?.()?.limit ?? patience(io.env, 'WHOLELOOP_REVIEW_MS', LIMIT_MS)
        const own = ofAngle(current(), name)
        const angle = plan.angles.find((item) => item.angle.name === name)?.angle as Angle
        const choice = refutes ? own.refuter : { client: own.client, model: own.model }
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
        const read = await readOnlyTurn({
          adapter: clientAdapter(choice.client, 'wl review run <target> [--client <id>]'),
          model: choice.model,
          prompt: promptOf(own, angle, refutes, again),
          work: dir,
          root,
          store,
          env: io.env,
          place: { id, home: `${id}-${name}${refutes ? '-second' : ''}` },
          marks: { [HEADLESS]: id, [STEP]: ANGLE, [CHECK]: refutes ? `${name}/refute` : name },
          limit,
          started: (leader) =>
            note((own) => {
              own.working = { ...mark, at: new Date().toISOString(), ...leader }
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
        const done: AngleTurn = {
          ...mark,
          client: choice.client,
          model: choice.model,
          at: read.at,
          seconds: read.seconds,
          tokens: read.tokens,
          ...(read.session ? { session: read.session } : {}),
          ...(read.environment ? { environment: read.environment } : {}),
          ...(ok
            ? {}
            : {
                problem: read.interrupted
                  ? INTERRUPTED
                  : changed
                    ? 'A file of the checkout changed while it was read.'
                    : (read.problem ?? 'It ended without recording its answer.'),
                ...(read.project && !changed ? { project: read.project } : {}),
              }),
        }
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
        return ok
      }
      const read = (angles: readonly AngleReview[]) =>
        atOnce(
          angles.map(({ angle }) => angle),
          plan.parallel,
          async (name) => {
            for (let tries = 1; !ofAngle(current(), name).read; tries += 1) {
              if (tries > TRIES) return
              // What was said before an answer was finished may be half of it.
              await save((record) => {
                const own = ofAngle(record, name)
                own.findings = carriedOf(own)
              })
              await turn(name, false, tries > 1)
            }
            for (let tries = 1; unanswered(ofAngle(current(), name)).length; tries += 1) {
              if (tries > TRIES) return
              await turn(name, true, tries > 1)
            }
          },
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
