// A preview must use the same choices as a new change without starting any client.
import { readConfig } from '../check/config.js'
import { resolvedSetting, type SettingKey } from '../check/settings.js'
import { standingAngles } from '../discover/angle-files.js'
import { chosenPlaces, placesOf, withRequired } from '../discover/places.js'
import { resolveBindings } from '../integrations/bindings.js'
import { parse } from '../shared/args.js'
import type { Command } from '../shared/command.js'
import { printJson } from '../shared/output.js'
import { requireRoot } from '../shared/root.js'
import { storeRoot } from '../state/location.js'
import { readUserConfig } from '../state/store.js'
import { choiceName } from './choice.js'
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

const usage = 'wl flow [--json]'

function preview(root: string, store: string, env: NodeJS.ProcessEnv) {
  const repo = readConfig(root)
  const user = readUserConfig(store)
  const setting = (key: SettingKey) => resolvedSetting(key, repo, user)
  const choices = currentChoices(root, store, env)
  const ways = researchWays(root, store)
  const plan = specGate(root, store, env)
  const build = buildGate(root, store, env)
  const mode = build?.minimum ? 'angles' : reviewModeOf(root, store)
  const phase = (name: string, key: SettingKey, readers: string[], limit: number, back: string) => {
    const choice = setting(key)
    const minimum = key === 'review-minimum' ? build : key === 'plan-minimum' ? plan : null
    const { value, source } = minimum?.minimum
      ? { value: minimum.minimum, source: minimum.flow ? 'flow' : minimum.from }
      : choice
    return {
      name,
      setting: key,
      value,
      source: choice.flow ? 'flow' : source,
      readers,
      parallel: Math.min(readers.length, limit),
      back,
    }
  }
  function research() {
    if (!ways.on)
      return phase(
        'Research',
        'research-angles',
        ['in the session'],
        1,
        'Missing evidence goes back to the sources.',
      )
    const all = placesOf(resolveBindings(root, store))
    const sources = withRequired(all, chosenPlaces(all, repo), ways.required)
    const files = [...standingAngles(root, env).values()]
    const readers = readerChoices(
      root,
      store,
      env,
      sources.map(
        ({ name }) => files.find((file) => file.source === name && !file.when) ?? { name },
      ),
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
    )
  }
  function angles(name: string, key: SettingKey, task: AnglePlan, gate: typeof plan) {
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
    )
  }
  function acceptance() {
    if (!build?.qa) return phase('QA', 'qa', [], 0, 'Off.')
    const { choice, readers, parallel } = qaPlan(root, store, env)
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
      ),
      parallel: each ? parallel : Math.min(parallel, readers),
    }
  }
  return {
    flow: String(setting('flow').value),
    phases: [
      research(),
      plan
        ? angles('Plan', 'plan-minimum', specAngles(root, store, env), plan)
        : phase(
            'Plan',
            'plan-minimum',
            [choiceName(choices.plan)],
            1,
            'Correct problems found by wl plan check.',
          ),
      phase(
        'Build',
        'verify',
        [choiceName(choices.build)],
        1,
        'Failed project checks send the build back.',
      ),
      acceptance(),
      mode === 'angles'
        ? angles(
            'Review',
            build?.minimum ? 'review-minimum' : 'run-review',
            anglePlan(root, store, env),
            build?.minimum ? build : null,
          )
        : phase(
            'Review',
            'run-review',
            mode === 'on' ? [choiceName(choices.review)] : [],
            1,
            mode === 'on' ? 'Advice only.' : 'Off unless requested.',
          ),
    ],
  }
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
    const { values } = parse(args, { json: { type: 'boolean' } }, usage)
    const result = preview(requireRoot(io.cwd), storeRoot(io.env), io.env)
    if (values.json) printJson(io, 'wholeloop/flow@1', result)
    else
      io.out(
        [
          `Flow: ${result.flow}`,
          ...result.phases.map(
            ({ name, readers, parallel, back, setting, value, source }) =>
              `${name}: ${readers.join('; ') || 'off'}\n  Up to ${parallel} at once. ${back} ${setting} = ${value} (${source})`,
          ),
        ].join('\n'),
      )
    return 0
  },
}
