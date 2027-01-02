// What wl setup asks (#627): only what nobody has decided and the repository does not say. The terminal
// and the skill of a client ask the same, so neither has a question or a recommendation of its own.
import { ADAPTERS } from '../../adapters/index.js'
import { DEFAULT_TEST_PATHS } from '../check/settings/checks.js'
import type { SetupChoice, SetupProjectQuestion, SetupQuestion } from '../contracts/setup.js'
import { readsCodeHost } from '../factory/authors.js'
import { englishList } from '../install/client.js'
import { recipeCatalog } from '../integrations/recipes.js'
import type { SetupAnswers } from '../state/store.js'
import type { Commands, Found } from './commands.js'

export const WORK = ['each', 'spec', 'alone'] as const
export type Work = (typeof WORK)[number]

/** Whether an answer is one of the ways to work. */
export const isWork = (value: string | undefined): value is Work =>
  WORK.some((known) => known === value)

const QUEUE = 'tasks.queue'
/** Asked with the values of a recipe whose accounts the code host does not know (#706). */
export const AUTHORS = 'authors'
const AUTHORS_HELP =
  'whose tasks wl starts with nobody there: names of accounts separated by commas, or anyone'

/** Asked with “alone” while no environment is connected (#790), as in alone.walls=none. */
export const WALLS = 'walls'
const WALLS_HELP =
  'its turns would work on this computer as you, with everything that you can read. Write none to let them, or leave it empty to connect an environment first'

interface Open {
  /** Nobody chose here when wl waits for the person, and no policy is in force. */
  work: boolean
  flow: boolean
  /** Clients on the PATH, the proposed one first. Empty when somebody chose one here. */
  clients: string[]
  /** Whether a command already reads the tasks. */
  queue: boolean
  /** Tracker recipes with a sign of them here, whatever the sign is. */
  trackers: string[]
  onGithub: boolean
  /** Whether the turns have an environment that wl can try. */
  walls: boolean
  recipes?: SetupChoice | undefined
  last: SetupAnswers
}

const commandOptions = (found: readonly Found[]) =>
  found.map(({ command, file }) => ({ value: command, label: command, from: file }))

/** Asked only when no file has a usual name. The usual ones are an answer for a project without tests yet. */
export const testsQuestion = (found: readonly Found[]): SetupProjectQuestion => ({
  name: 'tests',
  ask: 'Which files are tests? A new test has to fail without its change, so wl tries them apart.',
  options: [
    ...commandOptions(found),
    {
      value: DEFAULT_TEST_PATHS,
      label: 'None yet, and they will have a usual name, such as test/ or *_test.*',
      ...(found.length ? {} : { recommended: true }),
    },
    { value: 'none', label: 'The project has no files for its tests' },
  ],
})

/** Asked only for a check whose files wl cannot follow (#664). */
export const decidesQuestion = (command: string): SetupProjectQuestion => ({
  name: 'decides',
  ask: `Which files decide what ${command} checks? wl tells you when a change touches one of them.`,
  options: [{ value: 'none', label: 'None in this repository', recommended: true }],
})

/** The only thing that wl cannot work without, so it goes first. None is recommended: they are guesses. */
export const projectQuestions = (
  { proof, prepare }: Commands,
  unprepared: boolean,
  tests?: readonly Found[] | null,
): SetupProjectQuestion[] => [
  {
    name: 'check',
    ask: 'Which command proves that a change works?',
    options: commandOptions(proof),
    several: true,
  },
  ...(unprepared
    ? [
        {
          name: 'prepare' as const,
          ask: 'Does anything have to run first in a new copy of the project?',
          options: [
            ...commandOptions(prepare),
            {
              value: 'none',
              label: 'Nothing',
              ...(prepare.length ? {} : { recommended: true }),
            },
          ],
        },
      ]
    : []),
  ...(tests ? [testsQuestion(tests)] : []),
]

function work({ last, walls }: Open): SetupQuestion {
  const recommended = isWork(last.work) ? last.work : 'spec'
  const labels: Record<Work, string> = {
    each: 'With me at each decision: the spec, and the result before its commit',
    spec: 'With me on the spec, and the rest alone up to a draft pull request',
    alone: 'Alone from the task to a draft pull request, within limits that I see now',
  }
  return {
    name: 'work',
    ask: 'How do you want to work?',
    options: WORK.map((value) => ({
      value,
      label: labels[value],
      ...(value === recommended ? { recommended: true } : {}),
      ...(value === 'alone' && !walls ? { needs: [{ name: WALLS, help: WALLS_HELP }] } : {}),
    })),
  }
}

/** The kinds of work that can go to different clients and models, with the setting of each one. */
export const PARTS = {
  plan: { label: 'Plan', key: 'plan' },
  easy: { label: 'Easy tasks', key: 'build-easy' },
  build: { label: 'Normal tasks', key: 'build' },
  hard: { label: 'Hard tasks', key: 'build-hard' },
  review: { label: 'Review', key: 'review' },
} as const
export type Part = keyof typeof PARTS
export const PART_NAMES = Object.keys(PARTS) as Part[]

const client = ({ clients, last }: Open): SetupQuestion => ({
  name: 'client',
  ask:
    clients.length > 1
      ? [
          'Which clients can work in this project?',
          '  Choose who builds and who reads. Give the stronger model to acceptance',
          '  criteria, correctness and security before repeated code.',
        ].join('\n')
      : 'Which clients can work in this project?',
  ...(clients.length > 1 ? { several: true } : {}),
  options: clients.map((value) => ({
    value,
    label: ADAPTERS[value]?.experimental ? `${value} (experimental)` : value,
    ...((last.client?.split(',').includes(value) ?? clients.length === 1)
      ? { recommended: true }
      : {}),
  })),
  parts: PART_NAMES.map((name) => ({
    name,
    label: PARTS[name].label,
    // A client that is not on this machine cannot be proposed again.
    ...(clients.includes(last[name]?.split(':')[0] ?? '') ? { value: last[name] ?? '' } : {}),
  })),
})

/** The recipes that read a queue, each with what it needs to know. */
export function trackerRecipes(root: string, store: string, env: NodeJS.ProcessEnv) {
  return [...recipeCatalog(root, store).loaded]
    .filter(([, { bindings }]) => bindings.some(({ point }) => point === QUEUE))
    .map(([name, { values, note, bindings }]) => ({
      ...{ name, note },
      values: {
        ...values,
        ...(bindings.some(
          ({ point, source }) => point === QUEUE && !readsCodeHost(root, env, source),
        )
          ? { [AUTHORS]: AUTHORS_HELP }
          : {}),
      },
    }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

function tasks(
  { trackers, onGithub }: Open,
  known: ReturnType<typeof trackerRecipes>,
): SetupQuestion {
  const shown = known.filter(({ name }) => trackers.includes(name))
  const others = known.filter(({ name }) => !trackers.includes(name)).map(({ name }) => name)
  const recommended = onGithub && trackers.includes('github-issues') ? 'github-issues' : 'none'
  return {
    name: 'tasks',
    ask: 'Where are the tasks?',
    options: [
      ...shown.map(({ name, values }) => ({
        value: name,
        label:
          name === 'github-issues'
            ? 'The issues of this repository with the label wl-autonomous'
            : name.replaceAll('-', ' '),
        ...(name === recommended ? { recommended: true } : {}),
        ...(Object.keys(values).length
          ? { needs: Object.entries(values).map(([value, help]) => ({ name: value, help })) }
          : {}),
      })),
      {
        value: 'none',
        label: 'Nowhere yet: I start each change myself',
        ...(recommended === 'none' ? { recommended: true } : {}),
      },
    ],
    also: `${others.length ? `${englishList(others)}, or ` : ''}a command of yours: wl config bind tasks.queue command "<command>"`,
  }
}

const tools = ({ value, reason }: SetupChoice): SetupQuestion => ({
  name: 'recipes',
  ask: `Which of these should wl read? Found: ${reason}.`,
  several: true,
  options: value.split(',').map((name) => ({
    value: name,
    label: name.replaceAll('-', ' '),
    recommended: true,
  })),
})

/** Five at most. The order is the one of the work: who decides, who builds, what, and with what. */
export function openQuestions(
  open: Open,
  known: ReturnType<typeof trackerRecipes>,
): SetupQuestion[] {
  return [
    ...(open.work ? [work(open)] : []),
    ...(open.clients.length ? [client(open)] : []),
    ...(open.queue ? [] : [tasks(open, known)]),
    ...(open.recipes ? [tools(open.recipes)] : []),
    ...(open.flow
      ? [
          {
            name: 'flow' as const,
            ask: 'How much review do you want? Full can cost several times more than light.',
            options: [
              {
                value: 'light',
                label: 'Light: keep the current checks and reviews',
                recommended: true,
              },
              { value: 'full', label: 'Full: parallel research, plan review, QA and code review' },
            ],
          },
        ]
      : []),
  ]
}
