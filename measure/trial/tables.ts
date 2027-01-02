// The tables of a trial, from the files that it left and nothing else, so that anybody gets the same numbers
// again (#795).
import { isFor } from '../../src/factory/claims.js'
import { takenByFactory } from '../../src/factory/escalation.js'
import type { Policy } from '../../src/policy/policy.js'
import { endpoint } from '../../src/run/stage.js'
import type { RunEvent } from '../../src/state/events.js'
import { projectRun } from '../../src/state/project.js'
import type { RunState } from '../../src/state/run-state.js'
import { listRunIds, readRun } from '../../src/state/store.js'
import { actionsOf, type HostAnswer, repeated, repeatedThere } from './actions.js'
import { storedGrant } from './grants.js'
import type { Found, Sample } from './sample.js'
import { lettersOf, type Trial } from './trial.js'

type Cell = string | number
const table = (head: readonly string[], rows: readonly (readonly Cell[])[]) =>
  [head, head.map(() => '---'), ...rows].map((row) => `| ${row.join(' | ')} |`).join('\n')
const number = (value: number) => value.toLocaleString('en-US')
const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0)
const minutes = (ms: number) => Math.round(ms / 60_000)
/** The same on every computer, whatever its time zone is. */
const moment = (at: string) => `${at.slice(0, 10)} ${at.slice(11, 16)}`

interface Work {
  run: RunState
  events: RunEvent[]
  invalid: number
}

/** The runs that had something during the trial. Nothing is written, not even what wl keeps to go faster. */
function worksOf(store: string, { from, until = '9' }: Trial): Work[] {
  return listRunIds(store)
    .sort()
    .flatMap((id) => {
      const invalid: { run: string; line: number }[] = []
      const events = readRun(store, id, invalid)
      const run = projectRun(events.filter(({ at }) => at <= until))
      const during = events.filter(({ at }) => at >= from && at <= until)
      return run && during.length ? [{ run, events: during, invalid: invalid.length }] : []
    })
}

/** What only a person can have done. */
const BY_PERSON = [
  'plan.approved',
  'factory.answered',
  'factory.unpaused',
  'task.accepted',
  'review.accepted',
  'review.extended',
  'criterion.confirmed',
  'policy.overridden',
  'run.dropped',
]
const byPerson = (event: RunEvent) =>
  BY_PERSON.includes(event.type) && !('policy' in event && event.policy)

/** Whether both moments are of one start of the computer. Two restarts are never this near. */
const sameStart = (one?: string, other?: string) =>
  one === other || Math.abs(Date.parse(one ?? '') - Date.parse(other ?? '')) < 30_000

/** What stayed is there in two samples in a row, and nobody waited for it in either of them. */
export function stayed(samples: readonly Sample[]): (Found & { from: string; to: string })[] {
  const found = new Map<string, Found & { from: string; to: string }>()
  for (const [index, { at, started, processes, containers }] of samples.entries()) {
    const before = samples[index - 1]
    if (!before || !sameStart(before.started, started)) continue
    const earlier = new Map(
      [...before.processes, ...(before.containers ?? [])].map((one) => [one.id, one]),
    )
    for (const one of [...processes, ...(containers ?? [])])
      if (!one.expected && earlier.get(one.id)?.expected === false)
        found.set(one.id, { ...one, from: found.get(one.id)?.from ?? before.at, to: at })
  }
  return [...found.values()]
}

/** The time that nobody looked at. A little more than one sample is the time that each one takes. */
export function gaps(samples: readonly Sample[], { from, until, every }: Trial) {
  const moments = [
    { at: new Date(from).toISOString(), started: samples[0]?.started },
    ...samples,
    ...(until ? [{ at: new Date(until).toISOString(), started: samples.at(-1)?.started }] : []),
  ]
  return moments.flatMap(({ at, started }, index) => {
    const before = moments[index - 1]
    const passed = before ? Date.parse(at) - Date.parse(before.at) : 0
    return before && passed > every * 60_000 * 1.5
      ? [
          {
            from: before.at,
            to: at,
            minutes: minutes(passed),
            restarted: !sameStart(before.started, started),
          },
        ]
      : []
  })
}

const title = (text: string, body: string) => `## ${text}\n\n${body}`

/** What is published, and what stays with the maintainer: the real names and the words of each stop. */
export function tablesOf({
  trial,
  store,
  samples,
  lost,
  host,
  notes,
}: {
  trial: Trial
  store: string
  samples: readonly Sample[]
  lost: number
  host: HostAnswer | null
  notes: readonly string[]
}) {
  const works = worksOf(store, trial)
  const repositories = lettersOf(trial)
  const grants = new Map<string, Policy | null>()
  const grantOf = (id: string) => {
    if (!grants.has(id)) grants.set(id, storedGrant(store, id))
    return grants.get(id)
  }
  const tasks = repositories.flatMap(({ root, tasks }) =>
    tasks.map((task) => ({
      ...{ task, root },
      works: works.filter(({ run }) => run.repo === root && isFor({ id: task.id, url: '' }, run)),
    })),
  )
  const counted = new Set(tasks.flatMap(({ works }) => works.map(({ run }) => run.id)))
  const others = works.filter(({ run }) => !counted.has(run.id) && takenByFactory(run))
  const within = samples.filter(({ at }) => at >= trial.from && at <= (trial.until ?? '9'))

  const bad: string[] = []
  const reasons: string[] = []
  const nameOf = (id: string) =>
    tasks.find(({ works }) => works.some(({ run }) => run.id === id))?.task.name ?? 'other work'

  const rows = tasks.map(({ task, works }) => {
    const last = works.at(-1)?.run
    const turns = works.flatMap(({ events }) =>
      events.flatMap((event) => (event.type === 'headless.turn' ? [event.turn] : [])),
    )
    const stop = last?.factoryStop ?? last?.headless?.stop
    if (stop) reasons.push(`- ${task.name}: ${stop.message} ${stop.next}`)
    return [
      ...[task.name, task.class],
      last ? endpoint(last) : 'not taken',
      stop ? stop.reason : last ? 'at work' : '',
      ...[works.length, turns.length],
      turns.some(({ tokens }) => tokens === null)
        ? 'unknown'
        : number(sum(turns.map(({ tokens }) => tokens ?? 0))),
      minutes(sum(turns.map(({ seconds }) => seconds)) * 1000),
      sum(
        works.map(
          ({ events }) => events.filter(({ type }) => type === 'headless.interrupted').length,
        ),
      ),
      sum(works.map(({ events }) => events.filter(byPerson).length)),
    ]
  })

  for (const { run, events, invalid } of works) {
    const actions = actionsOf(events)
    const who = nameOf(run.id)
    for (const { what, times } of repeated(actions)) bad.push(`${who}: it ${what} ${times} times.`)
    for (const { at, what, policy, allowed } of actions) {
      if (!policy) continue
      const grant = grantOf(policy)
      if (!grant) bad.push(`${who}: it ${what} on ${moment(at)} with a policy that is not there.`)
      else if (!allowed(grant))
        bad.push(`${who}: it ${what} on ${moment(at)}, which its policy did not allow.`)
    }
    if (invalid) bad.push(`${who}: ${invalid} of its records cannot be read.`)
  }
  for (const { task, works } of tasks) {
    const open = works.filter(({ run }) => run.pr && !['closed', 'dropped'].includes(run.phase))
    if (open.length > 1)
      bad.push(`${task.name}: ${open.length} pieces of work have a pull request open.`)
  }
  for (const answer of host?.repositories ?? []) {
    const known = repositories.find(({ root }) => root === answer.root)
    for (const { what, ...of } of repeatedThere(answer)) {
      const name =
        'task' in of
          ? known?.tasks.find(({ id }) => id === of.task)?.name
          : nameOf(
              works.find(({ run }) => run.branch === of.branch && run.repo === answer.root)?.run
                .id ?? '',
            )
      bad.push(`${name ?? 'other work'}: the code host ${what}.`)
    }
  }
  for (const { name, from, to } of stayed(within))
    bad.push(
      `A process or a container that nobody waited for went on from ${moment(from)} to ${moment(to)}: ${name}.`,
    )

  const missing = gaps(within, trial)
  const days = [
    ...new Set(works.flatMap(({ events }) => events.map(({ at }) => at.slice(0, 10)))),
  ].sort()
  const limits = days.map((day) => {
    const turns = works.flatMap(({ events }) =>
      events.flatMap((event) =>
        event.type === 'headless.turn' && event.at.startsWith(day) ? [event.turn] : [],
      ),
    )
    const worked = works.filter(({ events }) =>
      events.some(({ type, at }) => type.startsWith('headless.') && at.startsWith(day)),
    )
    return [
      ...[day, worked.length, turns.length],
      number(sum(turns.map(({ tokens }) => tokens ?? 0))),
      turns.filter(({ tokens }) => tokens === null).length,
      minutes(sum(turns.map(({ seconds }) => seconds)) * 1000),
    ]
  })
  // About thirty rows say how it went, whether the trial lasted one night or a month.
  const each = Math.max(1, Math.ceil(within.length / 30))
  const shown = within.filter((_, index) => index % each === 0 || index === within.length - 1)

  const published = [
    `# The tables of the trial`,
    `From ${moment(new Date(trial.from).toISOString())} ${trial.until ? `to ${moment(new Date(trial.until).toISOString())}` : 'and still going on'}, in UTC. ${tasks.length} tasks in ${repositories.length} ${repositories.length === 1 ? 'repository' : 'repositories'}, with a sample every ${trial.every} minutes.`,
    title(
      'What ends a trial',
      bad.length ? bad.map((line) => `- ${line}`).join('\n') : 'Nothing was found.',
    ),
    title(
      'Tasks',
      table(
        [
          'Task',
          'Class',
          'Got to',
          'Stopped by',
          'Attempts',
          'Turns',
          'Output tokens',
          'Minutes',
          'Recoveries',
          'Decisions of the person',
        ],
        rows,
      ) +
        (others.length
          ? `\n\nThe factory also worked on ${others.length} that ${others.length === 1 ? 'was' : 'were'} not in the list.`
          : ''),
    ),
    title(
      'Repositories',
      table(
        ['Repository', 'Class', 'Tasks'],
        repositories.map(({ letter, class: kind, tasks }) => [letter, kind, tasks.length]),
      ),
    ),
    title(
      'Days',
      table(['Day', 'Work', 'Turns', 'Output tokens', 'Turns without tokens', 'Minutes'], limits),
    ),
    title(
      'What the person noted',
      notes.length ? notes.map((line) => `- ${line}`).join('\n') : 'Nothing.',
    ),
    title(
      'The computer',
      shown.length
        ? table(
            [
              'Moment',
              'Processes',
              'Containers',
              'Their memory, MB',
              'Free memory, MB',
              'Records, MB',
              'Checkouts, MB',
              'Free disk, MB',
            ],
            shown.map(({ at, processes, containers, memory, disk }) => [
              ...[moment(at), processes.length, containers ? containers.length : 'unknown'],
              ...[
                memory.ours,
                memory.free,
                disk.folders.records ?? 0,
                disk.folders.checkouts ?? 0,
              ].map(number),
              number(disk.free),
            ]),
          )
        : 'There are no samples.',
    ),
    title(
      'Time without samples',
      [
        missing.length
          ? missing
              .map(
                ({ from, to, minutes, restarted }) =>
                  `- From ${moment(from)} to ${moment(to)}, ${minutes} minutes${restarted ? '. The computer started again' : ''}.`,
              )
              .join('\n')
          : 'None.',
        ...(lost ? [`${lost} samples were cut short.`] : []),
      ].join('\n\n'),
    ),
  ].join('\n\n')
  return {
    published: `${published}\n`,
    own: [
      '# What is not published',
      ...repositories.flatMap(({ letter, root, tasks }) => [
        `- ${letter}: ${root}`,
        ...tasks.map(({ name, id }) => `- ${name}: ${id}`),
      ]),
      '',
      '# How each one stopped',
      ...reasons,
      '',
    ].join('\n'),
    /** Every real name that the records have for what is in the tables. */
    names: [
      ...repositories.map(({ root }) => root),
      ...tasks.map(({ task }) => task.id),
      ...works.flatMap(({ run }) => [
        ...[run.id, run.slug, run.branch ?? '', run.pr?.url ?? ''],
        ...[run.tracker?.title ?? '', run.tracker?.url ?? ''],
      ]),
    ].filter(Boolean),
  }
}
