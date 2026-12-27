// Where a plan is published, and what is there already. Every channel answers the same questions,
// so one flow compares, creates and records for all of them.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { publicationDestination, publishedItem } from '../contracts/publication.js'
import type { Value } from '../contracts/schema.js'
import { hostFor } from '../hosts/index.js'
import { type HostItem, type HostText, hostFailure } from '../hosts/plan-host.js'
import { type Binding, resolveBindings } from '../integrations/bindings.js'
import { trackerIssueNumber } from '../plan/issue.js'
import { CliError, EXIT } from '../shared/errors.js'
import { runCommand } from '../shared/process.js'
import { webUrl } from '../shared/web-url.js'
import type { RunState } from '../state/run-state.js'
import { workFolder } from '../workspace/paths.js'
import { fingerprint, ownPart } from './marks.js'

export type Published = Value<typeof publishedItem>
type Place = Pick<Published, 'number' | 'url' | 'file' | 'evidence'>
type Found =
  | { state: 'absent' }
  | { state: 'gone' }
  /** What is there cannot be read back, so only the record says which text it has. */
  | { state: 'unread'; text: string }
  | { state: 'there'; title: string; body: string }
export type Existing = Found & { place?: Place }

export interface Target {
  destination: Value<typeof publicationDestination>
  /** The same place has the same name in every run of the command. */
  name: string
  public?: boolean
  milestone: boolean
  /** Whether the issues hide the marks of wl, which only the code host does. */
  marks: boolean
  /** What is there for the milestone, or for a slice. It never changes anything. */
  find(slice?: string): Existing
  create(slice: string | undefined, text: HostText): Promise<Place> | Place
  update(slice: string | undefined, text: HostText, place: Place): Promise<Place> | Place
}

interface Scope {
  root: string
  store: string
  run: RunState
  /** What the milestone says, which is how one that was never recorded is recognised. */
  milestone: HostText
}

const failed = (message: string, next: string) => new CliError(message, EXIT.refused, next)

function hostTarget({ root, run, ...plan }: Scope, env: NodeJS.ProcessEnv): Target {
  const host = hostFor(root, env)
  host.requireAuth()
  const ask = <T>(what: string, call: () => T): T => {
    try {
      return call()
    } catch (error) {
      if (error instanceof CliError) throw error
      throw failed(
        `${host.cli} could not ${what}: ${hostFailure(error, env)}`,
        `check the connection and the access to the project, then run wl plan publish ${run.slug} again.`,
      )
    }
  }
  const { url, public: open } = ask('read the project', () => host.plan.project())
  const recorded = run.publication?.destination === url ? run.publication : undefined
  const milestones = ask('list the milestones', () => host.plan.milestones())
  // Titles are unique in a project, so the same title and text is the one of an interrupted run.
  const expected = fingerprint(plan.milestone.title, plan.milestone.body)
  let milestone =
    milestones.find(({ number }) => number === recorded?.milestone?.number) ??
    milestones.find(({ title, body }) => fingerprint(title, body) === expected)
  const listed = milestone
    ? ask('list the issues', () => host.plan.milestoneIssues(milestone?.number as number))
    : []
  const place = ({ number, url }: HostItem): Place => ({ number, url, evidence: 'observed' })
  const there = (item: HostItem): Existing => ({ state: 'there', ...item, place: place(item) })
  return {
    destination: { channel: 'host', host: host.id, url },
    name: url,
    public: open,
    milestone: true,
    marks: true,
    find(slice) {
      // One that was deleted is created again, because its issues need a milestone.
      if (!slice) return milestone ? there(milestone) : { state: 'absent' }
      const known = recorded?.issues.find((item) => item.slice === slice)
      const found =
        listed.find(({ number }) => number === known?.number) ??
        // The team can move an issue to another milestone, or copy one together with its mark.
        (known?.number
          ? ask(`read #${known.number}`, () => host.plan.issue(known.number as number))
          : listed.find(({ body }) => ownPart(body, run.id, slice)))
      if (found) return there(found)
      return known ? { state: 'gone', place: known } : { state: 'absent' }
    },
    create(slice, text) {
      if (!slice) {
        const taken = milestones.find(({ title }) => title.trim() === text.title)
        if (taken)
          throw failed(
            `There is already a milestone named “${text.title}” that wl has no record of: ${taken.url}`,
            'ask the person to rename that milestone, or to change the title of the PRD.',
          )
        milestone = ask('create the milestone', () => host.plan.createMilestone(text))
        return place(milestone)
      }
      const number = milestone?.number
      if (number === undefined) throw new Error('An issue needs its milestone first.')
      return place(
        ask(`create the issue of ${slice}`, () =>
          host.plan.createIssue({ ...text, milestone: number }),
        ),
      )
    },
    update(slice, text, at) {
      const number = at.number as number
      ask(`update ${slice ? `the issue of ${slice}` : 'the milestone'}`, () =>
        slice ? host.plan.updateIssue(number, text) : host.plan.updateMilestone(number, text),
      )
      return at
    },
  }
}

/** Run the command of the team that makes one item, and read the link that it has to print. */
export async function trackTask(
  source: string,
  { root, env, file, key }: { root: string; env: NodeJS.ProcessEnv; file: string; key: string },
): Promise<{ url: string } | { problem: string; ran: boolean }> {
  const result = await runCommand(source, {
    cwd: root,
    env: { ...env, WHOLELOOP_TASK_FILE: file, WHOLELOOP_TASK_KEY: key },
    timeoutMs: 120_000,
    captureStdout: true,
  })
  if (result.timedOut || result.exitCode !== 0) return { problem: 'did not finish', ran: false }
  const url = webUrl((result.stdout ?? '').trim().split('\n').at(-1)?.trim() ?? '')?.href
  return url ? { url } : { problem: 'did not print a link as its last line', ran: true }
}

/** Files for a command to send, or for somebody to take to a tracker that wl cannot reach. */
function fileTarget(scope: Scope, env: NodeJS.ProcessEnv, binding: Binding): Target {
  const { root, run } = scope
  const { source } = binding
  const channel = binding.channel as Exclude<Binding['channel'], 'none'>
  const name = `${channel}: ${source}`
  const recorded = run.publication?.destination === name ? run.publication.issues : []
  const fileOf = (slice: string | undefined) =>
    join(workFolder(root, run.slug), 'publish', `${slice}.md`)
  const write = (slice: string | undefined, { title, body }: HostText) => {
    const file = fileOf(slice)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, `# ${title}\n\n${body}\n`)
    return file
  }
  const send = async (slice: string | undefined, text: HostText): Promise<Place> => {
    const file = write(slice, text)
    if (channel !== 'command') return { file, evidence: 'prepared' }
    const made = await trackTask(source, { root, env, file, key: `${run.id}:slice:${slice}` })
    const again = `check the tasks.track command, then run wl plan publish ${run.slug} --create again. It uses the same key, so the command can find what it already created.`
    if ('problem' in made)
      throw failed(
        `The tasks.track command ${made.problem} for ${slice}.${made.ran ? '' : ` Its text is in ${file}.`}`,
        again,
      )
    const { url } = made
    // The command can create issues of this same repository, and those close with their number.
    const number = trackerIssueNumber(root, env, { id: '', title: '', body: '', url })
    return { url, file, evidence: 'observed', ...(number ? { number } : {}) }
  }
  return {
    destination: { channel, source },
    name,
    milestone: false,
    marks: false,
    find(slice) {
      const known = recorded.find((item) => item.slice === slice)
      if (!known) return { state: 'absent' }
      const { number, url, file, evidence } = known
      const place = {
        evidence,
        ...(number ? { number } : {}),
        ...(url ? { url } : {}),
        ...(file ? { file } : {}),
      }
      if (channel === 'command') return { state: 'unread', text: known.text, place }
      // Somebody can complete a prepared file, so it is compared like an issue.
      if (!file || !existsSync(file)) return { state: 'absent' }
      const [first = '', ...rest] = readFileSync(file, 'utf8').split('\n')
      return { state: 'there', title: first.replace(/^# /, ''), body: rest.join('\n'), place }
    },
    create: send,
    update: send,
  }
}

/** Where this plan goes: the issues of the code host, or files for any other tracker. */
export function targetOf(scope: Scope, env: NodeJS.ProcessEnv): Target {
  const binding = resolveBindings(scope.root, scope.store).find(
    ({ point }) => point === 'tasks.track',
  )
  // With none, the person says that no other tracker follows the slices.
  return binding && binding.channel !== 'none'
    ? fileTarget(scope, env, binding)
    : hostTarget(scope, env)
}
