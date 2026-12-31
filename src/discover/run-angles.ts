// Runs the readers of a research (#526). wl starts them, so it works the same in every client, and
// each source is read by somebody who does not know what the others found. What each one records stays
// in the run, so a command that is cut short goes on with what is missing.

import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { treeSnapshot } from '../build/tree.js'
import type { AdapterContext, TurnTool } from '../install/adapter.js'
import { type Choice, choiceName, type Resolved } from '../run/choice.js'
import { clientAdapter } from '../run/clients.js'
import { CHECK, RESEARCH, STEP, withoutSessions } from '../run/guard.js'
import { readOnlyTurn } from '../run/reader.js'
import { nextReader, readerFallback } from '../run/reader-fallback.js'
import { reachTool } from '../run/turn-tool.js'
import { atOnce } from '../shared/at-once.js'
import { patience } from '../shared/clock.js'
import { CliError, EXIT } from '../shared/errors.js'
import { HEADLESS } from '../shared/headless.js'
import type { Io } from '../shared/io.js'
import { stopGroup } from '../shared/processes.js'
import { projectRun } from '../state/project.js'
import { type ResearchAngle, readerTokens, unlooked } from '../state/research-angles.js'
import { appendEvent, readRun } from '../state/store.js'
import { RESEARCH_FOLDER } from './angle-files.js'
import { readerPrompt, refuterPrompt } from './angle-prompt.js'
import { askedInTurn } from './asked.js'
import type { Place } from './places.js'

/** One turn reads one source. What it did not record by then counts as no answer. */
const LIMIT_MS = 10 * 60 * 1000
const INTERRUPTED = 'The research was interrupted.'
const OTHERS = `The files in ${RESEARCH_FOLDER} are the questions of the readers. Leave them out of your answer.`
const USAGE = 'wl discover run <slug> [--client <id>]'

export interface Reader {
  angle: ResearchAngle
  place: Place
  choice: Resolved
  tool?: TurnTool
  /** Why only the session of the person can ask this source. */
  session?: string
}

const contextOf = (root: string, work: string, own: NodeJS.ProcessEnv): AdapterContext => {
  const env = withoutSessions(own)
  return { home: env.HOME || homedir(), env, root, cwd: work }
}

/**
 * Who asks each source. A tool is tried first, because some connections only work in the session of
 * the person, and a reader without its source would answer from memory.
 */
export async function readersOf(
  angles: readonly { angle: ResearchAngle; place: Place; choice: Resolved }[],
  { root, work, env }: { root: string; work: string; env: NodeJS.ProcessEnv },
): Promise<Reader[]> {
  const context = contextOf(root, work, env)
  const tried = new Map<string, ReturnType<typeof reachTool>>()
  return Promise.all(
    angles.map(async (asked): Promise<Reader> => {
      const { channel, source } = asked.place
      if (channel === 'person') return { ...asked, session: 'a person' }
      if (channel !== 'tool' || !source) return asked
      const adapter = clientAdapter(asked.choice.client, USAGE)
      const key = `${adapter.id} ${source}`
      const reaching = tried.get(key) ?? reachTool(adapter, source, context)
      tried.set(key, reaching)
      const reached = await reaching
      return 'problem' in reached
        ? { ...asked, session: reached.problem }
        : { ...asked, tool: reached.use }
    }),
  )
}

interface ResearchRun {
  root: string
  store: string
  /** The checkout that the readers of the repository see. */
  work: string
  id: string
  slug: string
  /** What the person asked. */
  whole: string
  io: Io
  readers: readonly Reader[]
  parallel: number
  budget: number
  /** What the session itself spent, or null when nobody can tell. */
  spent: number | null
}

interface Ran {
  angles: ResearchAngle[]
  /** Turns that did not start because the budget was already spent. */
  left: number
  changedCheckout: boolean
}

const anglesNow = (store: string, id: string) =>
  projectRun(readRun(store, id))?.research?.angles ?? []

/** Ends the client of a research whose command is gone, so two of them never answer one question. */
async function settle({ root, store, id }: Pick<ResearchRun, 'root' | 'store' | 'id'>) {
  for (const { angle, working } of anglesNow(store, id)) {
    if (!working) continue
    if (!(await stopGroup(working)))
      throw new CliError(
        `The client of an interrupted research may still be running (process ${working.pid}).`,
        EXIT.refused,
        'make sure that it has ended, then run it again.',
      )
    const { refutes, client, model, at } = working
    appendEvent(store, id, root, {
      type: 'discover.angle-turn',
      ...{
        angle,
        ...(refutes ? { refutes } : {}),
        client,
        model,
        ...(working.insteadOf ? { insteadOf: working.insteadOf } : {}),
        started: at,
      },
      // Nobody saw it end, so nobody knows what it spent.
      ...{ seconds: 0, tokens: null, problem: INTERRUPTED },
    })
  }
}

// The replacement must reach the same source with its own grants.
async function turn(
  { root, work, io }: ResearchRun,
  original: Reader,
  refutes: boolean,
  attempt: (
    reader: Reader,
    refutes: boolean,
    requested: Choice,
    tried: Choice[],
  ) => Promise<Choice | undefined>,
) {
  const { angle, place, choice } = original
  const requested = { client: choice.client, model: choice.model }
  const tried: Choice[] = []
  let reader = original
  for (;;) {
    const next = await attempt(reader, refutes, requested, tried)
    if (!next) return
    tried.push(next)
    // Tool grants belong to a client. Resolve the same source again.
    const [replacement] = await readersOf(
      [
        {
          angle,
          place,
          choice: {
            ...next,
            clientFrom: 'reader-fallback',
            modelFrom: next.model ? 'reader-fallback' : null,
          },
        },
      ],
      { root, work, env: io.env },
    )
    if (!replacement || replacement.session) return
    reader = replacement
  }
}

/**
 * Read every source that is still open, several at once, and have each finding looked at a second
 * time. It starts no turn once the budget is spent, and one that did not ask its source counts for
 * nothing.
 */
export async function runReaders(run: ResearchRun): Promise<Ran> {
  const { root, store, work, id, slug, whole, io, readers, budget } = run
  await settle(run)
  const current = (name: string): ResearchAngle => {
    const found = anglesNow(store, id).find(({ angle }) => angle === name)
    if (!found) throw new Error(`The research ${id} has no angle ${name}.`)
    return found
  }
  const overBudget = () => {
    const read = readerTokens(anglesNow(store, id))
    // Without records nobody can tell, and then the number of turns is the limit.
    return (run.spent ?? 0) + (read ?? 0) >= budget
  }
  let left = 0
  let leaving = false
  const leave = () => {
    leaving = true
  }
  const interrupted = () =>
    new CliError(INTERRUPTED, EXIT.negative, 'the same command goes on where it was.')
  const before = treeSnapshot(work)
  const limit = patience(io.env, 'WHOLELOOP_RESEARCH_MS', LIMIT_MS)

  const alternatives = readerFallback(root, store)
  const attempt = async (
    { angle: { angle: name }, place, choice, tool }: Reader,
    refutes: boolean,
    requested: Choice,
    tried: Choice[],
  ) => {
    if (leaving) throw interrupted()
    if (overBudget()) {
      left += 1
      return
    }
    const angle = current(name)
    const { client, model }: Choice = choice
    const mark = {
      ...(refutes ? { refutes: true as const } : {}),
      ...(tried.length ? { insteadOf: requested } : {}),
    }
    if (tried.length) io.err(`${name}: ${choiceName(choice)} instead of ${choiceName(requested)}.`)
    const reader = refutes ? `${name}/refute` : name
    const again = angle.turns.some(
      (turn) => Boolean(turn.refutes) === refutes && turn.problem !== undefined,
    )
    const prompt = refutes
      ? refuterPrompt({ slug, whole, place, again }, angle)
      : readerPrompt({ slug, whole, place, again }, angle)
    const wanted = unlooked(angle).map(({ number }) => number)
    const shown = io.live?.step(`${name}${refutes ? ', second look' : ''}`, () =>
      choiceName(choice),
    )
    const since = Date.now()
    const read = await readOnlyTurn({
      adapter: clientAdapter(client, USAGE),
      model,
      prompt:
        place.name === 'repository' && existsSync(join(work, RESEARCH_FOLDER))
          ? `${prompt}\n${OTHERS}`
          : prompt,
      ...{ work, root, store, limit, env: io.env },
      marks: { [HEADLESS]: id, [STEP]: RESEARCH, [CHECK]: reader },
      pages: place.name === 'web',
      ...(tool ? { tool } : {}),
      started: ({ pid, process }) =>
        appendEvent(store, id, root, {
          type: 'discover.angle-reading',
          ...{ angle: name, ...mark, client, model, pid, ...(process ? { process } : {}) },
        }),
    })
    const answers = readRun(store, id).flatMap((event) =>
      event.type === 'discover.angle-asked' &&
      event.reader === reader &&
      Date.parse(event.at) >= since
        ? [event.answered]
        : [],
    )
    const asked = askedInTurn(
      place,
      { client, session: read.session?.id, since },
      answers,
      withoutSessions(io.env),
      root,
    )
    const own = current(name)
    const unasked = asked === 'never' || asked === 'failed'
    const done = refutes ? !unlooked(own).length : Boolean(own.read)
    // A partial answer belongs to its author. Do not mix it with another
    // account's verdicts or mark a pending second look as unchecked too soon.
    const empty = refutes ? unlooked(own).length === wanted.length : !own.findings.length
    const next =
      !done && empty && !read.interrupted && !before.changed()
        ? nextReader(requested, tried, read.project, alternatives)
        : undefined
    if (!next && refutes && unasked)
      // It said something about a place that it did not visit.
      for (const number of wanted)
        appendEvent(store, id, root, {
          type: 'discover.angle-looked',
          ...{ angle: name, finding: number, result: 'unchecked' as const },
          note: `The second look did not get an answer from ${place.name}.`,
        })
    const problem = read.interrupted
      ? INTERRUPTED
      : !done
        ? (read.problem ?? 'It ended without recording its answer.')
        : unasked && !refutes && own.findings.length
          ? `It answered without ${asked === 'failed' ? 'an answer from' : 'asking'} ${place.name}.`
          : undefined
    appendEvent(store, id, root, {
      type: 'discover.angle-turn',
      ...{ angle: name, ...mark, client, model, started: read.at },
      ...{ seconds: read.seconds, tokens: read.tokens },
      ...(read.session ? { conversation: read.session } : {}),
      ...(problem ? { problem } : {}),
    })
    shown?.end(!problem)
    if (read.interrupted) throw interrupted()
    return next
  }

  // Each running turn ends itself at a signal. This keeps the next one from starting after it.
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, leave)
  try {
    await atOnce(
      readers.filter(({ session }) => !session),
      run.parallel,
      async (reader) => {
        if (!current(reader.angle.angle).read) await turn(run, reader, false, attempt)
        const now = current(reader.angle.angle)
        if (now.read && unlooked(now).length) await turn(run, reader, true, attempt)
      },
    )
  } finally {
    for (const signal of ['SIGINT', 'SIGTERM'] as const) process.removeListener(signal, leave)
  }
  return { angles: anglesNow(store, id), left, changedCheckout: Boolean(before.changed()) }
}
