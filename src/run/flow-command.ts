// A preview must use the same choices as a new change without starting any client.
import { loadRun } from '../build/context.js'
import {
  CONFIG_PATH,
  PROJECT_CONFIG,
  readConfig,
  readProjectConfig,
  readSharedConfig,
} from '../check/config.js'
import { resolvedSetting, type SettingKey, settingIn } from '../check/settings.js'
import { standingAngles } from '../discover/angle-files.js'
import { chosenPlaces, placesOf, withRequired } from '../discover/places.js'
import { englishList } from '../install/client.js'
import { resolveBindings } from '../integrations/bindings.js'
import { USER_CONFIG } from '../rules/order.js'
import { parse } from '../shared/args.js'
import type { Command } from '../shared/command.js'
import { usageError } from '../shared/errors.js'
import { printJson } from '../shared/output.js'
import { requireRoot } from '../shared/root.js'
import { wrap } from '../shared/text.js'
import { storeRoot } from '../state/location.js'
import type { RunState } from '../state/run-state.js'
import { readUserConfig } from '../state/store.js'
import { type Choice, choiceName, sameModel } from './choice.js'
import {
  type AnglePlan,
  anglePlan,
  buildGate,
  currentChoices,
  qaPlan,
  readerChoices,
  researchWays,
  reviewModeOf,
  specAngles,
  specGate,
} from './clients.js'
import { historyLines, recordedHistory } from './history.js'

const usage = 'wl flow [<slug>] [--json]'

function decisions(root: string, store: string, env: NodeJS.ProcessEnv, run?: RunState) {
  const repo = readConfig(root)
  const user = readUserConfig(store)
  const saved = run?.flow ? { flow: run.flow } : null
  const setting = (key: SettingKey) => resolvedSetting(key, saved, repo, user)
  const shared = readSharedConfig(root)
  const personal = readProjectConfig(root)
  const fileOf = (key: SettingKey, personOnly = false) => {
    if (!personOnly && settingIn(shared, key) !== undefined) return CONFIG_PATH
    if (settingIn(personal, key) !== undefined) return PROJECT_CONFIG
    return USER_CONFIG
  }
  const choices = currentChoices(root, store, env)
  const ways = researchWays(root, store, run?.flow)
  // Reopen the gate the change actually saw, including an explicit absence.
  // Reading today's minimum here would promise a check the build cannot run.
  const plan =
    run?.flow && run.kind === 'change'
      ? (run.planReviews?.gate ?? null)
      : specGate(root, store, env, run?.flow)
  const build =
    run?.branch || run?.gate ? (run.gate ?? null) : buildGate(root, store, env, run?.flow)
  const mode = build?.minimum ? 'angles' : reviewModeOf(root, store)
  const phase = (
    name: string,
    key: SettingKey,
    readers: string[],
    limit: number,
    back: string,
    display: { who: string; reason: string; workers: [string, Choice][]; detail?: string[] },
    readsOwnWork = false,
  ) => {
    const choice = setting(key)
    const frozenPlan = run?.flow && run.kind === 'change' && key === 'plan-minimum'
    const frozenBuild = run?.branch && (key === 'review-minimum' || key === 'qa')
    const minimum = key === 'review-minimum' ? build : key === 'plan-minimum' ? plan : null
    const qa = !build?.qa ? 'off' : build.qa.mode === 'each' ? 'each' : 'on'
    const value =
      minimum?.minimum ||
      (key === 'qa' && frozenBuild ? qa : frozenPlan || frozenBuild ? 'none' : choice.value)
    // An explicit choice can have changed files since the gate was recorded.
    const source =
      minimum?.flow || (choice.flow && value === choice.value)
        ? 'flow'
        : frozenPlan || frozenBuild
          ? 'change'
          : minimum?.minimum
            ? minimum.from
            : choice.source
    return {
      name,
      ...(readsOwnWork ? { sameModel: true as const } : {}),
      display,
      ...(source === 'file' || source === 'repository' || source === 'user'
        ? { sourceFile: fileOf(key, source === 'user') }
        : {}),
      setting: key,
      value,
      source,
      readers,
      parallel: Math.min(readers.length, limit),
      back,
    }
  }
  return { setting, fileOf, choices, ways, plan, build, mode, phase, repo }
}

function research(
  root: string,
  store: string,
  env: NodeJS.ProcessEnv,
  { ways, phase, repo }: ReturnType<typeof decisions>,
) {
  if (!ways.on)
    return phase(
      'Research',
      'research-angles',
      ['in the session'],
      1,
      'Missing evidence goes back to the sources.',
      { who: 'in the session', reason: 'Missing evidence', workers: [] },
    )
  const all = placesOf(resolveBindings(root, store))
  const sources = withRequired(all, chosenPlaces(all, repo), ways.required)
  const files = [...standingAngles(root, env).values()]
  const readers = readerChoices(
    root,
    store,
    env,
    sources.map(({ name }) => files.find((file) => file.source === name && !file.when) ?? { name }),
  )
  return phase(
    'Research',
    'research-angles',
    readers.map((reader, i) => {
      const source = sources[i]
      return `${source?.name}: ${source?.channel === 'person' ? 'a person' : choiceName(reader)}`
    }),
    ways.parallel,
    'A missing required source holds the brief.',
    {
      who: '1 per source',
      reason: 'Source missing',
      workers: readers.flatMap((reader, i): [string, Choice][] => {
        const source = sources[i]
        return !source || source.channel === 'person' ? [] : [[source.name, reader]]
      }),
      detail: sources
        .filter((source) => source.channel === 'person')
        .map((source) => `${source.name}: a person`),
    },
  )
}

function preview(root: string, store: string, env: NodeJS.ProcessEnv, run?: RunState) {
  const here = decisions(root, store, env, run)
  const { setting, fileOf, choices, plan, build, mode, phase } = here
  function angles(name: string, key: SettingKey, task: AnglePlan, gate: typeof plan) {
    const writer = name === 'Plan' ? choices.plan : choices.build
    const readers = task.angles.map(({ angle, choice }) => {
      const score = gate?.angles.find((item) => item.angle === angle.name)?.minimum
      return `${angle.name}: ${choiceName(choice)}${score ? ` (minimum ${score})` : ''}`
    })
    const back = gate
      ? `Minimum ${gate.minimum}. Revise any angle below its score, up to ${gate.rounds} rounds.`
      : 'Advice only.'
    return phase(
      name,
      key,
      readers,
      task.parallel,
      `${name === 'Plan' ? `Writer: ${choiceName(choices.plan)}. ` : ''}${choiceName(task.refuter)} tries to refute the findings. ${back}`,
      {
        who: `${name === 'Plan' ? 'Writer, ' : ''}${readers.length} angles + refuter`,
        reason: gate ? `Below ${gate.minimum} (${gate.rounds} rounds)` : 'Advice only',
        workers: [
          ...(name === 'Plan' ? [['writer', choices.plan] as [string, Choice]] : []),
          ...task.angles.map(({ angle, choice }): [string, Choice] => [angle.name, choice]),
          ['refuter', task.refuter],
        ],
        detail: gate?.angles
          .filter((angle) => angle.minimum !== gate.minimum)
          .map((angle) => `${angle.angle} minimum ${angle.minimum}`),
      },
      task.angles.some(({ choice }) => sameModel(writer, choice)) ||
        sameModel(writer, task.refuter),
    )
  }
  function acceptance() {
    if (!build?.qa)
      return phase('QA', 'qa', [], 0, 'Off.', {
        who: 'off',
        reason: 'wl config set qa on',
        workers: [],
      })
    const { choice, tests, refuter, readers, parallel } = qaPlan(root, store, env)
    const each = build.qa.mode === 'each'
    const names = each
      ? [`One per criterion: ${choiceName(choice)}`]
      : Array.from({ length: readers }, (_, i) => `Reader ${i + 1}: ${choiceName(choice)}`)
    return {
      ...phase(
        'QA',
        'qa',
        names,
        parallel,
        `A demonstrated failure sends the build back. Up to ${build.qa.rounds} rounds.`,
        {
          who: each ? '1 per criterion' : `${readers} readers`,
          reason: `Failure (${build.qa.rounds} rounds)`,
          workers: [
            ['readers', choice],
            ['tests', tests],
            ['second look', refuter],
          ],
        },
        [choice, tests, refuter].some((reader) => sameModel(choices.build, reader)),
      ),
      parallel: each ? parallel : Math.min(parallel, readers),
    }
  }
  return {
    ...(run ? { slug: run.slug } : {}),
    ...(!run?.flow && setting('flow').source === 'file' ? { sourceFile: fileOf('flow') } : {}),
    flow: String(setting('flow').value),
    phases: [
      research(root, store, env, here),
      plan
        ? angles(
            'Plan',
            'plan-minimum',
            specAngles(root, store, env, { names: plan.angles.map(({ angle }) => angle) }),
            plan,
          )
        : phase(
            'Plan',
            'plan-minimum',
            [choiceName(choices.plan)],
            1,
            'Correct problems found by wl plan check.',
            { who: 'Writer', reason: 'wl plan check', workers: [['writer', choices.plan]] },
          ),
      phase(
        'Build',
        'verify',
        [choiceName(choices.build)],
        1,
        'Failed project checks send the build back.',
        { who: 'Builder', reason: 'Failed checks', workers: [['builder', choices.build]] },
      ),
      acceptance(),
      mode === 'angles'
        ? angles(
            'Review',
            build?.minimum ? 'review-minimum' : 'run-review',
            anglePlan(root, store, env, {
              names: build?.minimum ? build.angles.map(({ angle }) => angle) : undefined,
            }),
            build?.minimum ? build : null,
          )
        : phase(
            'Review',
            'run-review',
            mode === 'on' ? [choiceName(choices.review)] : [],
            1,
            mode === 'on' ? 'Advice only.' : 'Off unless requested.',
            mode === 'on'
              ? { who: 'Reviewer', reason: 'Advice only', workers: [['reviewer', choices.review]] }
              : { who: 'off', reason: 'wl config set run-review on', workers: [] },
            mode === 'on' && sameModel(choices.build, choices.review),
          ),
    ],
  }
}

function table({ flow, sourceFile, phases, slug }: ReturnType<typeof preview>) {
  // Group by the resolved pair. Reader labels can contain punctuation or a score.
  const roles = new Map<string, { choice: Choice; names: string[] }>()
  for (const { name, display } of phases) {
    for (const [part, choice] of display.workers) {
      const client = choiceName(choice)
      const group = roles.get(client) ?? { choice, names: [] }
      group.names.push(`${name} ${part}`)
      roles.set(client, group)
    }
  }
  const own = phases.filter((phase) => phase.sameModel).map(({ name }) => name)
  const [usual, ...others] = [...roles.values()].sort((a, b) => b.names.length - a.names.length)
  const rows = phases.map(({ name, display, parallel, setting, value, source, sourceFile }) => [
    name,
    display.who,
    parallel ? String(parallel) : '',
    display.reason,
    `${setting}=${value} (${sourceFile ?? source})`,
  ])
  const heading = ['Phase', 'Who', 'Max', 'What sends it back', 'Setting (origin)']
  const widths = heading
    .slice(0, 4)
    .map((word, i) => Math.max(word.length, ...rows.map((row) => row[i]?.length ?? 0)))
  // Keep the command to enable an idle phase intact. A long location
  // can use the space above the table instead of wrapping a phase.
  const used = widths.reduce((total, width) => total + width, 0)
  const origins = new Set<string>()
  for (const [i, row] of rows.entries()) {
    const file = phases[i]?.sourceFile
    if (!file || used + 4 + (row[4]?.length ?? 0) <= 100) continue
    const alias = file === CONFIG_PATH ? 'shared' : file === PROJECT_CONFIG ? 'project' : 'user'
    origins.add(`${alias} = ${file}`)
    row[4] = (row[4] ?? '').replace(file, alias)
  }
  const gap = rows.some((row) => used + 8 + (row[4]?.length ?? 0) > 100) ? ' ' : '  '
  const format = (row: string[]) =>
    row
      .map((field, i) => field.padEnd(widths[i] ?? 0))
      .join(gap)
      .trimEnd()
  return [
    `Flow: ${flow} (${slug ?? sourceFile ?? 'default'})`,
    ...origins,
    ...(usual ? [wrap(`Client: ${choiceName(usual.choice)}`, 100)] : []),
    ...others.map(({ choice, names }) => {
      const different =
        choice.client === usual?.choice.client
          ? (choice.model ?? 'default model')
          : choiceName(choice)
      return wrap(`${names.join(', ')}: ${different}`, 100)
    }),
    '',
    format(heading),
    ...rows.map(format),
    ...(own.length ? [`The same model writes and reads in ${englishList(own)}.`] : []),
    ...phases.flatMap(
      ({ name, display }) =>
        display.detail?.map((detail) => wrap(`${name} details: ${detail}`, 100)) ?? [],
    ),
  ].join('\n')
}

/** Explain the current choices without recording work or spending a turn. */
export const flowCommand: Command = {
  summary: 'Show who works on a change and what sends it back',
  forms: [
    {
      usage,
      does: 'Show the phases and their settings in this repository.',
      schemas: ['flow@1'],
      example: 'wl flow',
    },
  ],
  async run(args, io) {
    const {
      values,
      positionals: [slug, ...extra],
    } = parse(args, { json: { type: 'boolean' } }, usage, true)
    if (extra.length) throw usageError('Name at most one change.', usage)
    const root = requireRoot(io.cwd)
    const run =
      slug === undefined
        ? undefined
        : loadRun(io, slug, usage, { allowDropped: true, allowOutside: true, allowQuestion: true })
            .run
    const result = preview(root, storeRoot(io.env), io.env, run)
    const history = run ? recordedHistory(run) : []
    if (values.json) {
      const phases = result.phases.map(({ display: _display, ...phase }) => phase)
      printJson(io, 'wholeloop/flow@1', {
        ...result,
        phases,
        ...(history.length ? { history } : {}),
      })
    } else if (history.length && run?.headless?.turns.some((turn) => turn.step !== 'plan')) {
      // The three-round account should fit without paging through a second
      // table of settings. JSON retains the pinned preview for scripts.
      io.out(['Recorded work', ...historyLines(history)].join('\n'))
    } else {
      io.out(
        [
          table(result),
          ...(history.length ? ['', 'Recorded work', ...historyLines(history)] : []),
        ].join('\n'),
      )
    }
    return 0
  },
}
