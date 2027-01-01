// What the steps without a person would run with, and where wl keeps its records.
import { ADAPTERS } from '../../adapters/index.js'
import { sandboxNote } from '../agent/session.js'
import { absent, turnEnv } from '../policy/variables.js'
import { choiceName } from '../run/choice.js'
import {
  angleSources,
  checkSourceLine,
  checkSourceOf,
  reviewSourceLine,
  reviewSourceOf,
  stepSourceLine,
  stepSourceName,
  stepSources,
} from '../run/choice-lines.js'
import { anglePlan, checksResearch, currentChoices, reviewModeOf } from '../run/clients.js'
import { findOnPath } from '../shared/path-command.js'
import { probeWrite, writeRefusal } from '../state/writable.js'
import { laterRefusal } from '../state/written-by.js'
import type { Checked, Ready } from './lines.js'

/** Whether the store can be written, which it finds out by writing. */
export function storeFindings(store: string, env: NodeJS.ProcessEnv): Checked[] {
  let refused = laterRefusal(store)
  try {
    if (!refused) probeWrite(store)
  } catch (error) {
    refused = writeRefusal(error, env, sandboxNote(env))
    if (!refused) throw error
  }
  return [
    {
      name: 'store',
      ok: !refused,
      detail: refused?.message ?? store,
      ...(refused ? { next: refused.next } : {}),
    },
  ]
}

/** The variables that a turn asks for and this environment does not have. */
export function variableFindings(
  root: string | null,
  store: string,
  env: NodeJS.ProcessEnv,
): Checked[] {
  const missing = absent(turnEnv(root, store), env)
  if (!missing.length) return []
  return [
    {
      name: 'turn-env',
      ok: false,
      detail: `${missing.join(', ')} ${missing.length === 1 ? 'is' : 'are'} not set here, so a turn without you would not receive ${missing.length === 1 ? 'it' : 'them'}`,
      next: 'set it in your shell, or change the list with wl config set turn-env <names>',
    },
  ]
}

/** The client and the model of each step, with where each choice comes from. */
export function chosenSources(
  root: string | null,
  store: string,
  env: NodeJS.ProcessEnv,
  all: boolean,
) {
  let headless: ReturnType<typeof stepSources> = []
  let review: ReturnType<typeof reviewSourceOf> = null
  let research: ReturnType<typeof checkSourceOf> = null
  let angles: ReturnType<typeof angleSources> | null = null
  try {
    if (all) {
      const choices = currentChoices(root, store, env)
      headless = stepSources(choices)
      const mode = reviewModeOf(root, store)
      review = reviewSourceOf(choices, mode === 'on')
      if (mode === 'angles') angles = angleSources(anglePlan(root, store, env))
      research = checkSourceOf(choices, checksResearch(root, store))
    }
  } catch {
    // A config that cannot be read has its own error elsewhere.
  }
  return { headless, review, research, angles }
}

export type Sources = ReturnType<typeof chosenSources>

/** Whether the client of each step is here, and the steps that can run without a session. */
export function stepFindings(
  { headless, review, research, angles }: Sources,
  env: NodeJS.ProcessEnv,
) {
  const findings: Checked[] = []
  const shown = [
    ...headless.map((source) => ({
      source,
      name: `headless ${stepSourceName(source)}`,
      line: stepSourceLine(source),
    })),
    ...(review
      ? [{ source: review, name: 'headless review', line: reviewSourceLine(review) }]
      : []),
    ...(angles
      ? [
          ...angles.angles.map((source) => ({ source, name: `review, ${source.angle}` })),
          { source: angles.refuter, name: 'review, second look' },
        ].map((shown) => ({
          ...shown,
          line: stepSourceLine({ step: 'build', ...shown.source }),
        }))
      : []),
    ...(research
      ? [{ source: research, name: 'check of a brief', line: checkSourceLine(research) }]
      : []),
  ]
  const steps: Ready['steps'] = []
  for (const { source, name, line } of shown) {
    const ready = Object.hasOwn(ADAPTERS, source.client) && findOnPath(source.client, env)
    // Nobody chose the default client, so the person may not know that another can take its place.
    const hint = /[-.]client in /.test(source.clientFrom) ? '' : ', and wl setup proposes another'
    findings.push({
      name,
      ok: Boolean(ready),
      detail: `${line}${ready ? '' : `; ${source.client} is not on your PATH${hint}`}`,
      ...(ready ? {} : { next: `install ${source.client}, or choose another with wl config set` }),
    })
    if (ready)
      steps.push({
        step: `the ${name.replace(/^headless /, '')}`,
        choice: source.model ? choiceName(source) : source.client,
      })
  }
  return { findings, steps }
}
