// The task of a signal, made where the team has its tasks. Each attempt is recorded before it is made
// and names itself in the task, so one that nobody confirmed is looked for and never repeated (#551).
import { randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { cardNames, moveBinding } from '../factory/move.js'
import { hostFor } from '../hosts/index.js'
import { hostFailure } from '../hosts/plan-host.js'
import { sha256 } from '../install/files.js'
import { resolveBindings } from '../integrations/bindings.js'
import type { Policy } from '../policy/policy.js'
import { trackTask } from '../publication/target.js'
import { seeCard, seeTask } from '../seen/task.js'
import { CliError, EXIT } from '../shared/errors.js'
import { remoteUrl } from '../shared/git.js'
import { runCommand } from '../shared/process.js'
import { takeRepositoryTask } from '../state/store.js'
import { planTemplate } from '../templates/choice.js'
import {
  changeRecord,
  currentTask,
  isOpen,
  judge,
  openSignal,
  ownTask,
  type Place,
  readingOf,
  recordedTasks,
  recordOf,
  type Source,
  type SourceRecord,
  signalPreference,
  sourceStanding,
  takeInTurn,
} from './sources.js'
import { type SignalText, signalText } from './text.js'

type Task = SourceRecord['tasks'][number]
const HOUR = 60 * 60_000
const refuse = (message: string, next: string) => new CliError(message, EXIT.refused, next)

interface Destination {
  name: string
  public: boolean
  create(text: SignalText, key: { mark: string; name: string }): Promise<string>
  /** The task of an attempt that nobody confirmed, or null when it was never made. */
  find(mark: string, since: number): string | null
}

export const PUBLIC = 'The project is public: anyone can read what this task says.'

/** Where the tasks of the team go. Null without a tracker that wl can write in. */
export function destinationOf(
  { root, store }: Place,
  env: NodeJS.ProcessEnv,
  /** What the task is for, so that the two kinds never find each other's. */
  kind: 'signal' | 'follow-up' = 'signal',
): Destination | { none: string } {
  const markOf = (mark: string) => `<!-- wholeloop ${kind} ${mark} -->`
  const binding = resolveBindings(root, store).find(({ point }) => point === 'tasks.track')
  if (binding?.channel === 'command')
    return {
      name: `the tasks.track command: ${binding.source}`,
      public: false,
      // The command has the same key each time, so it can find what it already made.
      find: () => null,
      async create({ title, body }, { name }) {
        const folder = mkdtempSync(join(tmpdir(), `wl-${kind}-`))
        try {
          const file = join(folder, 'task.md')
          writeFileSync(file, `# ${title}\n\n${body}\n`)
          const made = await trackTask(binding.source, { root, env, file, key: `${kind}:${name}` })
          if ('problem' in made)
            throw refuse(`The tasks.track command ${made.problem}.`, 'check it.')
          return made.url
        } finally {
          rmSync(folder, { recursive: true, force: true })
        }
      },
    }
  if (binding) {
    const { channel, source } = binding
    return {
      none:
        channel === 'none'
          ? 'tasks.track is bound to none, so there is no tracker.'
          : `wl cannot write in ${source}. Take the text there.`,
    }
  }
  if (!remoteUrl(root))
    return { none: 'This repository has no code host and no tasks.track command.' }
  const host = hostFor(root, env)
  const ask = <T>(what: string, call: () => T): T => {
    try {
      return call()
    } catch (error) {
      if (error instanceof CliError) throw error
      throw refuse(
        `${host.cli} could not ${what}: ${hostFailure(error, env)}`,
        'check the connection and the access to the project.',
      )
    }
  }
  host.requireAuth()
  const { url, public: open } = ask('read the project', () => host.plan.project())
  return {
    name: url,
    public: open,
    async create({ title, body }, { mark }) {
      return ask('create the task', () =>
        host.plan.createIssue({ title, body: `${body}\n\n${markOf(mark)}` }),
      ).url
    },
    find(mark, since) {
      const found = ask('look for the task', () => host.plan.issuesSince(new Date(since)))
      return found.find(({ body }) => body.includes(markOf(mark)))?.url ?? null
    },
  }
}

/** Who sends a task that no person sends: its policy, and why it cannot be sent now. */
export interface BySelf extends Pick<Policy, 'task'> {
  look(): string | null
}

/**
 * Refuses when the policy ended or was changed since it was read. Call it just before something
 * that others see.
 */
export const requireLook = (by: BySelf | undefined) => {
  const refused = by?.look()
  if (refused) throw refuse(`${refused}.`, 'see wl policy show.')
}

/** Put a task that exists in the queue, with the name that the team gave to that state. */
export async function queueTask(
  { root, store }: Place,
  env: NodeJS.ProcessEnv,
  task: { id: string; url?: string },
  texts = {
    unbound: 'It has a task already.',
    failed: 'The next reading tries again.',
  },
  by?: BySelf,
): Promise<string | null> {
  const name = cardNames(root, store).queued
  const command = moveBinding(root, store)
  if (!name || !command)
    return `${texts.unbound} To put it in the queue, bind tasks.move and name the state with wl config set queue-states "queued=Ready".`
  const refused = by?.look()
  if (refused) return `Its task did not move to ${name}. ${refused}.`
  const { exitCode, timedOut } = await runCommand(command.source, {
    cwd: root,
    timeoutMs: 30_000,
    env: {
      ...env,
      WHOLELOOP_TASK_ID: task.id,
      WHOLELOOP_TASK_URL: task.url ?? '',
      WHOLELOOP_TASK_STATE: 'queued',
      WHOLELOOP_TASK_TO: name,
      WHOLELOOP_TASK_FROM: '',
    },
  })
  return exitCode === 0
    ? null
    : `Its task did not move to ${name}${timedOut ? ' in 30 seconds' : ''}. ${texts.failed}`
}

/** A signal with the text of its task. Refuses one that is already closed. */
export function textOf(
  place: Place,
  source: Source,
  id: string,
  env: NodeJS.ProcessEnv,
  now: number,
) {
  const reading = readingOf(place, env)
  const { item, shown, record } = openSignal(reading, source, id, now)
  const { when } = source.rules
  const text = signalText(source.name, item, {
    template: planTemplate(place.root, env, 'signal'),
    details: signalPreference(place, 'signals-details') === 'on',
    ...(when && judge(source.rules, item).deserves ? { when } : {}),
    ...(shown.returned ? { returned: shown.returned } : {}),
  })
  return { item, shown, record, text }
}

const utcDay = (at: string) => at.slice(0, 10)

/** Only one command sends for a source, so two passes at once cannot make two tasks or one too many. */
export async function sending<T>(
  place: Place,
  name: string,
  work: () => Promise<T>,
  /** Two lanes of the factory start work of one source at the same moment. */
  inTurn = false,
) {
  const { root, store } = place
  const task = `signals ${name}`
  const release = await (inTurn ? takeInTurn(place, task) : takeRepositoryTask(store, root, task))
  if (!release)
    throw refuse(`Another wl command is sending the tasks of ${name}.`, 'wait until it ends.')
  try {
    return await work()
  } finally {
    release()
  }
}

/** Make the task of one signal. The caller holds the source. Returns its address. */
async function make(
  place: Place,
  source: Source,
  id: string,
  destination: Destination,
  env: NodeJS.ProcessEnv,
  now: number,
  by?: BySelf,
): Promise<string> {
  const { shown, record, text } = textOf(place, source, id, env, now)
  const { name } = source
  const before = currentTask(record, id)
  if (before?.state === 'done' && before.url) return before.url
  const at = new Date(now).toISOString()
  const task: Task = before
    ? { ...before, at }
    : {
        id,
        kind: 'created',
        state: 'sending',
        mark: randomBytes(8).toString('hex'),
        created: at,
        at,
        title: text.title,
      }
  const keep = (next: Task) =>
    changeRecord(place, name, (record) => ({
      ...record,
      tasks: [...record.tasks.filter(({ mark }) => mark !== next.mark), next],
    }))
  await keep(task)
  // The clock of the host can be behind this one.
  const found = before ? destination.find(task.mark, Date.parse(task.created) - HOUR) : null
  if (!found) requireLook(by)
  const again = record.tasks.filter((old) => old.id === id && old.mark !== task.mark).length
  const url =
    found ??
    (await destination.create(text, {
      mark: task.mark,
      name: `${name}:${id}${shown.returned && again ? `:${again + 1}` : ''}`,
    }))
  const made: Task = { ...task, state: 'done', url }
  await keep(made)
  const seen = await seeTask({ ...place, env, grant: by }, { url, title: task.title }, false)
  await keep({ ...made, seen })
  return url
}

const sentToday = (record: SourceRecord | undefined, now: number) =>
  (record?.tasks ?? []).filter(({ at }) => utcDay(at) === utcDay(new Date(now).toISOString()))

export interface Sent {
  source: string
  id: string
  url?: string
  queued?: true
}

/** What `signals-action create` does after a reading: the tasks that are missing, up to the limit. */
export async function sendDeserving(
  place: Place,
  source: Source,
  env: NodeJS.ProcessEnv,
  now: number,
  notes: string[],
  by?: BySelf,
): Promise<Sent[]> {
  const { name, rules } = source
  const sent: Sent[] = []
  const say = (text: string) => notes.push(`${name}: ${text}`)
  const deserve = () => sourceStanding(readingOf(place, env), source, now).deserve
  if (rules.problem) return sent
  const wanting = () => {
    const record = recordOf(place, name)
    return (
      deserve()
        .filter(
          (shown) =>
            isOpen(shown) ||
            shown.uncertain ||
            // One that the team has already goes into the queue, and only once.
            (shown.task && !shown.slug && record && !currentTask(record, shown.id)),
        )
        // What has its place already goes first, so that the limit cannot leave it half done.
        .sort((a, b) => Number(Boolean(b.uncertain)) - Number(Boolean(a.uncertain)))
    )
  }
  if (!wanting().length) return sent
  try {
    await sending(place, name, async () => {
      let destination: ReturnType<typeof destinationOf> | undefined
      for (const shown of wanting()) {
        const record = recordOf(place, name)
        const today = sentToday(record, now)
        // One of today that nobody confirmed has its place already.
        if (today.length >= rules.perDay && !today.some(({ id }) => id === shown.id)) {
          say(`${shown.id} waits, because per-day is ${rules.perDay}.`)
          break
        }
        const item = record?.items.find(({ id }) => id === shown.id)
        const own = item && ownTask(place.root, env, item)
        if (own) {
          const problem = await queueTask(place, env, own, undefined, by)
          if (problem) {
            say(`${shown.id}: ${problem}`)
            continue
          }
          const at = new Date(now).toISOString()
          const reader = { ...place, env, grant: by }
          const queued = cardNames(place.root, place.store).queued ?? ''
          // Without its address, no later pass can look again.
          const seen = await seeCard(reader, { id: own.id, url: own.url ?? '' }, queued, !own.url)
          await changeRecord(place, name, (record) => ({
            ...record,
            tasks: [
              ...record.tasks,
              {
                ...{ id: shown.id, kind: 'queued' as const, state: 'done' as const, at },
                ...{ mark: randomBytes(8).toString('hex'), created: at, title: shown.title },
                ...(own.url ? { url: own.url } : {}),
                seen,
              },
            ],
          }))
          sent.push({
            source: name,
            id: shown.id,
            queued: true,
            ...(own.url ? { url: own.url } : {}),
          })
          continue
        }
        destination ??= destinationOf(place, env)
        if ('none' in destination) {
          say(`${destination.none} Its signals stay in wl signals.`)
          break
        }
        const url = await make(place, source, shown.id, destination, env, now, by)
        if (destination.public && !sent.some(({ queued }) => !queued)) say(PUBLIC)
        sent.push({ source: name, id: shown.id, url })
      }
    })
  } catch (error) {
    if (!(error instanceof CliError)) throw error
    say(`${error.message} The next reading looks for the task before it tries again.`)
  }
  return sent
}

/** What identifies a text and where it goes, so that the person agrees to exactly that. */
export const digestOf = ({ name }: Destination, { title, body }: SignalText) =>
  sha256(JSON.stringify([name, title, body]))

/** What the person reads before they send a task, and whether they have read this same text. */
export async function sendOne(
  place: Place,
  source: Source,
  id: string,
  env: NodeJS.ProcessEnv,
  now: number,
  create: boolean,
) {
  const { name } = source
  const { shown, text, record } = textOf(place, source, id, env, now)
  if (shown.slug)
    throw refuse(
      `${id} is being corrected in ${shown.slug}.`,
      `look at it with wl status ${shown.slug}.`,
    )
  if (shown.task) throw refuse(`${id} is already a task: ${shown.task}.`, 'work on that one.')
  const destination = destinationOf(place, env)
  if ('none' in destination)
    throw refuse(destination.none, `start it here with wl signals start ${name} ${id}.`)
  const digest = digestOf(destination, text)
  const seen = record.shown?.id === id && record.shown.digest === digest
  if (!create || !seen) {
    await changeRecord(place, name, (record) => ({ ...record, shown: { id, digest } }))
    return { shown, text, destination, refused: create }
  }
  const url = await sending(place, name, () => make(place, source, id, destination, env, now))
  const after = recordedTasks(place)
    .filter((task) => task.source === name && task.id === id)
    .at(-1)?.seen
  return { shown, text, destination, url, seen: after }
}
