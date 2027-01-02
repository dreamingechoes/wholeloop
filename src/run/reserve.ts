// A model that neither plans nor builds a change writes the checks that its builder does not see, and
// another reader takes away the ones that the task does not ask for (#684). wl runs them on the code of
// today before anybody counts on them: nothing here is believed because a model says it.
import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { endLeftovers } from '../agent/turn.js'
import type { RunContext } from '../build/context.js'
import { runReserved } from '../build/reserved.js'
import { appSettings } from '../check/chosen.js'
import { readConfig } from '../check/config.js'
import { checkTimeoutMs, detectOrRefuse } from '../check/report.js'
import type { headlessStop, reservesTurn } from '../contracts/headless.js'
import type { Value } from '../contracts/schema.js'
import { GUIDE_FILE, GuideProblem, pickGuide } from '../guides/give.js'
import { ProjectEnvironmentError } from '../integrations/project-runner.js'
import { parseCriterion } from '../plan/criteria.js'
import type { Level } from '../plan/difficulty.js'
import {
  type Left,
  parseVerdicts,
  parseWritten,
  secondLookPrompt,
  type Written,
  writerPrompt,
} from '../plan/reserve-prompt.js'
import { keepApproved, RESERVED_TEMPLATE, readReserved, telling } from '../plan/reserved.js'
import { askedText } from '../plan/review.js'
import { checkedText } from '../plan/standing.js'
import { type Policy, usageFor } from '../policy/policy.js'
import { levelOfRun, reservedLimit, sameModelStop } from '../policy/reserved.js'
import { closeCheckout, openCheckout, PLANNED } from '../review/pinned.js'
import { rulesFor, rulesLines } from '../rules/inventory.js'
import { patience } from '../shared/clock.js'
import { CliError, EXIT } from '../shared/errors.js'
import { headCommit } from '../shared/git.js'
import { HEADLESS } from '../shared/headless.js'
import type { Io } from '../shared/io.js'
import { clearDraft, draftOf, writeReservedFiles } from '../state/reserved.js'
import {
  appendEvent,
  newRunId,
  readRun,
  readRunFile,
  takeRepositoryTask,
  writeRunFile,
} from '../state/store.js'
import { openWorkFolder } from '../workspace/paths.js'
import { type Choice, choiceName, sameModel } from './choice.js'
import {
  buildersOf,
  clientAdapter,
  currentChoices,
  type ReserveChoices,
  requireClients,
  reserveChoices,
  reserveNeeds,
} from './clients.js'
import { CHECK, RESERVE, STEP, withoutSessions } from './guard.js'
import { limitProblem, resumeText } from './limit.js'
import { environmentProblem, type ProjectProblem } from './project-problem.js'
import { type Read, readOnlyTurn } from './reader.js'
import { nextReader, readerFallback } from './reader-fallback.js'

type Reserves = Value<typeof reservesTurn>
type Stop = Value<typeof headlessStop>
type Silent = { problem: string; project?: ProjectProblem }
type Done = { rules: Written[]; left: Left[]; checkedBy?: Choice }

const LIMIT_MS = 10 * 60 * 1000
/** One more try to correct what wl found wrong. A third costs more than a check is worth. */
const TRIES = 2
/** What a check printed, for the model that wrote it. */
const SHOWN = 1000
const LEFT = 'reserved-left.json'

const PASSES = 'It passes on the code of today, and so does every other one that was left.'

/** What was left out of the last answer, with the reasons. Only the person reads it. */
export const leftOut = (store: string, run: string): Left[] =>
  JSON.parse(readRunFile(store, run, LEFT) ?? '[]')

/** The line of a rule, or null when a criterion cannot hold it as it is. */
function lineOf({ text, app, command }: Written): string | null {
  const quote = command.includes('"') ? '`' : '"'
  const line = `${text} — checked by ${app ? 'app command' : 'command'} ${quote}${command}${quote}`
  const read = parseCriterion(line)
  const [check, ...more] = read?.checks ?? []
  return read?.text === text && !more.length && check && 'command' in check
    ? check.command === command
      ? `- [ ] ${line}`
      : null
    : null
}

/** The files of these rules, and the ones that they take from another. */
function filesOf(rules: readonly Written[], all: readonly Written[]) {
  const own = rules.flatMap(({ files }) => files)
  const words = [...rules.map(({ command }) => command), ...own.map(({ content }) => content)]
  const lent = all
    .filter((rule) => !rules.includes(rule))
    .flatMap(({ files }) => files)
    .filter(({ path }) => words.some((text) => text.includes(path.split('/').at(-1) ?? path)))
  return [...lent, ...own]
}

const put = (store: string, run: string, title: string, rules: Written[], all: Written[]) =>
  writeReservedFiles(
    store,
    run,
    `${title}${rules.map((rule) => lineOf(rule)).join('\n')}\n`,
    filesOf(rules, all),
  )

interface Writing {
  context: Pick<RunContext, 'root' | 'store' | 'run'>
  /** The approved spec, or the checked one while a person prepares its approval. */
  spec: string
  choices: ReserveChoices
  io: Io
  /** Starts one turn and records it. It throws when nothing more should start. */
  turn(
    reserves: Reserves,
    choice: Choice,
    start: (
      hooks: Pick<
        Parameters<typeof readOnlyTurn>[0],
        'limit' | 'tokens' | 'started' | 'conversation'
      >,
    ) => Promise<Read>,
    insteadOf?: Choice,
  ): Promise<Read>
}

const INTERRUPTED = 'The turn was interrupted.'
const silent = ({ problem, project }: Read): Silent => ({
  problem: problem ?? 'It ended without its answer.',
  ...(project ? { project } : {}),
})

// Only this inspection can change hands. The policy approved a particular
// writer independent of the builder. A different writer needs a new decision.
async function secondLook(
  wanted: Choice,
  alternatives: Choice[],
  checks: Written[],
  ask: (choice: Choice, again: boolean) => Promise<Read>,
) {
  const tried: Choice[] = []
  let choice = wanted
  let attempts = 0
  for (;;) {
    const read = await ask(choice, attempts > 0)
    const verdicts = parseVerdicts(read.message ?? '')
    if (checks.every((_, index) => verdicts.has(index))) return { choice, verdicts }
    const next = nextReader(wanted, tried, read.project, alternatives)
    if (next) {
      tried.push(next)
      choice = next
      continue
    }
    attempts++
    if (attempts >= TRIES || read.project)
      return read.problem
        ? silent(read)
        : { problem: 'The second reader did not answer for each check.' }
  }
}

// The two roles keep their original prompts and permission marks. Even
// a replacement starts a fresh process with its own accounting hooks.
function askAboutChecks({
  turn,
  io,
  root,
  store,
  run,
  work,
  id,
}: Pick<Writing, 'turn' | 'io'> & Writing['context'] & { work: string; id: string }) {
  return async (reserves: Reserves, choice: Choice, prompt: string, insteadOf?: Choice) => {
    if (insteadOf)
      io.err(`Reserved checks: ${choiceName(choice)} instead of ${choiceName(insteadOf)}.`)
    const read = await turn(
      reserves,
      choice,
      (hooks) =>
        readOnlyTurn({
          ...{ adapter: clientAdapter(choice.client, 'wl plan reserve <slug> --write') },
          ...{ model: choice.model, prompt, work, root, store, env: io.env },
          place: { id: run.id, home: newRunId('reserved') },
          marks: { [HEADLESS]: run.id, [STEP]: RESERVE, [CHECK]: id },
          ...hooks,
        }),
      insteadOf,
    )
    if (read.interrupted)
      throw new CliError(INTERRUPTED, EXIT.negative, 'the same command starts it again.')
    return read
  }
}

/** What a model wrote and what stayed of it. Nothing is in use yet, and nobody approved it. */
async function writeReserved({
  context,
  spec,
  choices: { writer, reader },
  io,
  turn,
}: Writing): Promise<Done | Silent> {
  const { root, store, run } = context
  // One for each run, so that starting again takes the place of what an interrupted one left.
  const id = `${run.id}-reserved`
  const draft = draftOf(run.id)
  const commit = run.base ?? headCommit(root)
  const level: Level = levelOfRun(run)
  const limit = reservedLimit(root, store)
  const { text: guide } = pickGuide({ root, store, env: io.env }, 'reserve', {
    base: commit,
    reader: writer,
  })
  const folder = openWorkFolder(root, id)
  const [asked, document] = PLANNED
  writeFileSync(join(folder, asked), askedText(context, readRun(store, run.id)))
  writeFileSync(join(folder, document), spec)
  try {
    const checkout = openCheckout(root, {
      id,
      head: commit,
      folder,
      plan: { run: run.id, hash: '' },
    })
    const work = checkout.dir
    writeFileSync(join(work, checkout.folder, GUIDE_FILE), `${guide}\n`)
    const place = {
      asked: `${checkout.folder}/${asked}`,
      spec: `${checkout.folder}/${document}`,
      guide: `${checkout.folder}/${GUIDE_FILE}`,
      rules: rulesLines(rulesFor(root, withoutSessions(io.env), 'plan', spec, [])),
    }
    const answer = askAboutChecks({ turn, io, root, store, run, work, id })
    /** What each rule does on the code of today, and why one of them cannot be used. */
    const tried = async (all: Written[]) => {
      const wrong = new Map<Written, string>()
      const usable = all.filter((rule, index) => {
        const again = all.findIndex(({ text }) => text === rule.text) < index
        const why = again
          ? 'The same rule is there twice.'
          : lineOf(rule)
            ? null
            : 'Its command has quotes that wl cannot keep. Put it in a file, and run that file.'
        if (why) wrong.set(rule, why)
        return !why
      })
      if (!usable.length) return { wrong, fails: [] }
      put(store, draft, '', usable, all)
      const known = readReserved(store, draft)
      const results = await runReserved(
        { root, store, run: { ...run, id: draft } },
        { commit },
        { cwd: root, env: io.env, timeoutMs: checkTimeoutMs(detectOrRefuse(root), {}) },
      )
      for (const [index, rule] of usable.entries()) {
        const result = results[index]
        const own = known.rules[index]
        const tells = own ? telling(store, draft, { ...known, rules: [own] })[0] : undefined
        if (!result || result.status === 'no answer')
          wrong.set(
            rule,
            `It gave no answer: ${result?.reason ?? 'wl could not run it'}.${result?.output ? ` It printed: ${result.output.slice(-SHOWN)}` : ''}`,
          )
        else if (tells)
          wrong.set(rule, 'The builder reads the rule, and it says a value that its check uses.')
      }
      return {
        wrong,
        fails: usable.filter(
          (rule, index) => results[index]?.status === 'failed' && !wrong.has(rule),
        ),
      }
    }

    let before: { answer: string; problems: string[] } | undefined
    let all: Written[] = []
    let rules: Written[] = []
    let fails: Written[] = []
    const left: Left[] = []
    const drop = (rule: Written, why: string) => {
      left.push({ rule: rule.text, why })
      rules = rules.filter((other) => other !== rule)
    }
    const app = Boolean(appSettings(readConfig(root)))
    for (let tries = 1; ; tries += 1) {
      const read = await answer(
        'rules',
        writer,
        writerPrompt(place, { limit, level, app, ...(before ? { before } : {}) }),
      )
      if (!read.message) {
        if (tries < TRIES && !read.project) continue
        return silent(read)
      }
      const parsed = parseWritten(read.message)
      all = parsed.rules.slice(0, limit)
      rules = all
      const seen = await tried(all)
      fails = seen.fails
      const problems = [
        ...parsed.problems,
        ...[...seen.wrong].map(([{ text }, why]) => `"${text}": ${why}`),
        ...(all.length && !fails.length
          ? [
              'None of them fails on the code of today, so together they prove nothing about the change. At least one has to.',
            ]
          : []),
      ]
      if (problems.length && tries < TRIES) {
        before = { answer: read.message, problems }
        continue
      }
      for (const [rule, why] of seen.wrong) drop(rule, why)
      break
    }
    /** A set that passes without the change says nothing about it. */
    const settle = () => {
      if (!rules.some((rule) => fails.includes(rule))) for (const rule of rules) drop(rule, PASSES)
    }
    settle()
    let checkedBy: Choice = reader
    if (rules.length) {
      const asking = rules
      const checked = await secondLook(
        reader,
        readerFallback(root, store),
        asking,
        (choice, again) =>
          answer(
            'second look',
            choice,
            secondLookPrompt(place, asking, again),
            choice === reader ? undefined : plain(reader),
          ),
      )
      if ('problem' in checked) return checked
      const { verdicts } = checked
      checkedBy = checked.choice
      for (const [index, rule] of asking.entries()) {
        const verdict = verdicts.get(index)
        if (verdict && !verdict.asked) drop(rule, verdict.why)
      }
      settle()
    }
    writeRunFile(store, run.id, LEFT, `${JSON.stringify(left, null, 2)}\n`)
    if (rules.length) {
      const note = `A model wrote these checks: ${choiceName(writer)}. Another reader took away what the task does not ask for.\n\n`
      put(store, run.id, `${RESERVED_TEMPLATE(run.slug)}${note}`, rules, all)
    }
    return { rules, left, checkedBy }
  } finally {
    clearDraft(store, run.id)
    closeCheckout(root, id)
    rmSync(folder, { recursive: true, force: true })
  }
}

const plain = ({ client, model }: Choice): Choice => ({ client, model })

/** What the record keeps of them, which never has a word of a rule. */
function writtenEvent(
  { store, run }: Pick<RunContext, 'store' | 'run'>,
  { rules, left, checkedBy }: Done,
  { writer, reader }: ReserveChoices,
  builders: readonly Choice[],
) {
  const { hash } = readReserved(store, run.id)
  return {
    type: 'reserved.written' as const,
    ...{ count: rules.length, left: left.length },
    ...(rules.length && hash ? { hash } : {}),
    ...{ writer: plain(writer), reader: plain(checkedBy ?? reader) },
    ...(builders.some((builder) => sameModel(writer, builder)) ? { sameModel: true as const } : {}),
  }
}

/** Prepares them inside a headless run. Returns why it has to stop, if it does. */
export async function reserveForRun(
  {
    context,
    policy,
    choices,
    builders,
    required,
  }: {
    context: RunContext
    policy: Policy
    choices: ReserveChoices
    builders: readonly Choice[]
    required: boolean
  },
  io: Io,
): Promise<Stop | null> {
  const { root, store, run } = context
  const { slug } = run
  const halt = (reason: Stop['reason'], message: string, next?: string): Stop => ({
    ...{ reason, step: 'build' },
    message: `The reserved checks are not ready, and nothing was built. ${message}`,
    next: next ?? `Run wl run ${slug} to go on with it.`,
  })
  const same = required ? sameModelStop(choices.writer, builders) : null
  if (same) return halt('refused', same.message, same.next)
  const release = takeRepositoryTask(store, root, `reserved checks of ${run.id}`)
  if (!release) return halt('refused', 'Another command is preparing them.')
  let limited: ReturnType<typeof limitProblem> = null
  const now = () => io.clock?.now() ?? Date.now()
  const record = (event: Parameters<typeof appendEvent>[3]) =>
    appendEvent(store, run.id, root, event)
  try {
    requireClients(reserveNeeds(choices), io.env, `wl run ${slug}`, root)
    io.err(
      `${slug}, reserved checks: ${choiceName(choices.writer)} writes them, and ${choiceName(choices.reader)} looks at them again.`,
    )
    const written = await writeReserved({
      ...{ context, choices, io },
      spec: readRunFile(store, run.id, 'spec.md') ?? '',
      async turn(reserves, choice, start, insteadOf) {
        const used = usageFor(policy, store, io.env, run, now())
        limited = limitProblem(policy, used, now())
        if (limited) throw new CliError(limited.problem, EXIT.refused, 'wl policy show')
        const reserved = {
          tokens: Math.min(
            policy.tokens.run - (used.current.tokens ?? 0),
            policy.tokens.day - (used.day.tokens ?? 0),
          ),
          seconds: Math.min(
            policy.seconds.run - used.current.seconds,
            policy.seconds.day - used.day.seconds,
          ),
        }
        const review = newRunId('reserved')
        const mark = { review, reserves, ...(insteadOf ? { insteadOf } : {}) }
        record({
          type: 'headless.turn-started',
          ...{ step: 'build', ...mark, using: plain(choice), reserved },
        })
        const shown = io.live?.step(
          `${slug}: reserved checks${reserves === 'rules' ? '' : ', second look'}`,
          () => choiceName(choice),
        )
        const read = await start({
          limit: Math.min(
            patience(io.env, 'WHOLELOOP_REVIEW_MS', LIMIT_MS),
            reserved.seconds * 1000,
          ),
          tokens: reserved.tokens,
          started: ({ pid, process }) =>
            record({ type: 'headless.client', pid, ...(process ? { process } : {}) }),
          conversation: (session) =>
            record({
              type: 'headless.conversation',
              conversation: { client: choice.client, id: session },
            }),
        })
        shown?.end(Boolean(read.message))
        const unmeasured = read.tokens === null
        record({
          type: 'headless.turn',
          turn: {
            ...{ step: 'build', ...mark, at: read.at, seconds: read.seconds, recorded: [] },
            tokens: unmeasured ? reserved.tokens : read.tokens,
            ...(unmeasured ? { allowance: true as const } : {}),
            ...(read.problem ? { message: read.problem } : {}),
            ...(read.session ? { session: read.session } : {}),
            ...plain(choice),
            ...(read.environment ? { environment: read.environment } : {}),
          },
        })
        return read
      },
    })
    if ('problem' in written)
      return {
        ...halt('client', written.problem),
        ...(written.project ? { project: written.project } : {}),
      }
    keepApproved(store, run.id, readReserved(store, run.id))
    record({ ...writtenEvent(context, written, choices, builders), grant: policy.id })
    return null
  } catch (error) {
    if (!(error instanceof CliError)) throw error
    const over = limited as ReturnType<typeof limitProblem>
    if (over)
      return {
        ...halt(
          'limit',
          over.problem,
          over.resumes ? resumeText(slug, over.resumes) : 'Review wl policy show and the run cost.',
        ),
        ...(over.resumes ? { resumes: over.resumes } : {}),
      }
    return {
      ...halt('refused', error.message, error.next),
      ...(error instanceof ProjectEnvironmentError ? { project: environmentProblem(null) } : {}),
      // Every other task would meet it too.
      ...(error instanceof GuideProblem ? { project: { kind: 'base' as const } } : {}),
    }
  } finally {
    release()
  }
}

/** Prepares them for a person, who reads them before anything uses them. */
export async function reserveForPerson(context: Writing['context'], io: Io): Promise<Left[]> {
  const { root, store, run } = context
  const usage = `wl plan reserve ${run.slug} --write`
  const choices = reserveChoices(root, store, io.env)
  requireClients(reserveNeeds(choices), io.env, usage, root)
  const release = takeRepositoryTask(store, root, `reserved checks of ${run.id}`)
  if (!release)
    throw new CliError('Another command is preparing them.', EXIT.refused, 'wait for it to end.')
  const turns: (Choice & { seconds: number; tokens: number | null; insteadOf?: Choice })[] = []
  try {
    await endLeftovers(root, store, run.id, io.env)
    const written = await writeReserved({
      ...{ context, choices, io },
      spec: run.specHash
        ? (readRunFile(store, run.id, 'spec.md') ?? '')
        : checkedText(context).text,
      async turn(reserves, choice, start, insteadOf) {
        const shown = io.live?.step(
          reserves === 'rules' ? 'the reserved checks' : 'a second look at them',
          () => choiceName(choice),
        )
        const read = await start({ limit: patience(io.env, 'WHOLELOOP_REVIEW_MS', LIMIT_MS) })
        shown?.end(Boolean(read.message))
        turns.push({
          ...plain(choice),
          seconds: read.seconds,
          tokens: read.tokens,
          ...(insteadOf ? { insteadOf } : {}),
        })
        return read
      },
    })
    const failed = 'problem' in written ? written.problem : undefined
    const steps = currentChoices(root, store, io.env)
    appendEvent(store, run.id, root, {
      ...writtenEvent(
        context,
        'problem' in written ? { rules: [], left: [] } : written,
        choices,
        buildersOf(steps, [levelOfRun(run)]),
      ),
      ...(failed ? { problem: failed } : {}),
      turns,
    })
    if ('problem' in written)
      throw new CliError(
        `No reserved check was written. ${written.problem}`,
        EXIT.negative,
        `run ${usage} again, or write them yourself.`,
      )
    return written.left
  } finally {
    release()
  }
}
