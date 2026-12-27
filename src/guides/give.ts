// Hands a step its guide (#583): wl knows which model will read it, so the model never chooses its own.
// The text is one file in the work folder, the same way in every client and in every checkout.

import { lstatSync, unlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { sessionEntries } from '../agent/records.js'
import { detectSession } from '../agent/session.js'
import type { startGuide } from '../contracts/guides.js'
import type { Value } from '../contracts/schema.js'
import { sha256 } from '../install/files.js'
import { CliError, EXIT } from '../shared/errors.js'
import type { RunEvent } from '../state/events.js'
import { appendEvent, readRun, readRunFile, writeRunFile } from '../state/store.js'
import { workFolder } from '../workspace/paths.js'
import { chooseGuide, guideRules, knownClients, type Reader } from './choose.js'
import {
  GUIDES_FOLDER,
  type GuideStep,
  guideFor,
  isStep,
  readGuides,
  type StepGuide,
} from './files.js'

export const GUIDE_FILE = 'guide.md'
type Given = Extract<RunEvent, { type: 'guide.given' }>

/** Told apart from other refusals, because no task can solve it and the factory has to stop (#549). */
export class GuideProblem extends CliError {}

export interface PickedGuide extends StepGuide {
  step: GuideStep
  hash: string
  reader: Reader
  unknownModel?: true
  /** The step already had it, so there is nothing new to record. */
  kept?: true
}

const textFile = (step: GuideStep) => `guide-${step}.md`

/** The model that is answering in this session, from the client's own records. */
export function sessionReader(root: string, env: NodeJS.ProcessEnv): Reader {
  const session = detectSession(env)
  if (!session) return {}
  const context = { home: env.HOME || homedir(), env, root, cwd: root }
  const model = (sessionEntries(session.client, session.id, context) ?? [])
    .filter((entry) => entry.role === 'agent' && !entry.subagent && entry.model)
    .at(-1)?.model
  return { client: session.client, ...(model ? { model } : {}) }
}

/** What the step was given since it began. A plan that opens again and a follow-up begin anew. */
export function lastGuide(events: readonly RunEvent[], step: GuideStep): Given | undefined {
  const begins = step === 'plan' ? 'build.replanned' : 'build.reopened'
  const since = events.map(({ type }) => type as string).lastIndexOf(begins)
  return events
    .slice(since + 1)
    .filter((event): event is Given => event.type === 'guide.given' && event.step === step)
    .at(-1)
}

interface Place {
  root: string
  store: string
  env: NodeJS.ProcessEnv
}

/** The guide of a step, or why it has to stop. Nothing is written yet, so a refusal leaves nothing. */
export function pickGuide(
  { root, store, env }: Place,
  step: GuideStep,
  {
    run,
    base,
    given,
    reader,
    inTurn = false,
  }: {
    /** The work that goes on, which keeps its guide while the same model reads it. */
    run?: string
    /** The commit whose guides count, so that a change cannot write its own. */
    base?: string
    given?: string
    reader?: Reader
    /** A turn that wl started has its guide already, and only asks where it is. */
    inTurn?: boolean
  } = {},
): PickedGuide {
  const rules = guideRules(root, store, base)
  const last = run === undefined ? undefined : lastGuide(readRun(store, run), step)
  const kept = run === undefined || !last ? null : readRunFile(store, run, textFile(step))
  // The records of a session can be long, so they are only read when a rule needs the model.
  const needs = rules.some(({ pattern }) => !/^\*+$/.test(pattern))
  const who = reader ?? (needs && !given && !inTurn ? sessionReader(root, env) : {})
  const same = last?.client === who.client && last?.model === (who.model ?? undefined)
  if (last && kept !== null && (inTurn || (same && (!given || given === last.name))))
    return {
      ...{ step, name: last.name, source: last.source, text: kept, hash: last.hash },
      ...(last.file ? { file: last.file } : {}),
      ...{ reader: who, kept: true },
    }
  const chosen = chooseGuide(rules, who, given, knownClients())
  const guide = guideFor(readGuides(root, env, base), chosen.name, step)
  if ('problem' in guide) {
    const from = chosen.from
      ? ` It is chosen by ${chosen.from === '--guide' ? chosen.from : `guides in ${chosen.from}`}.`
      : ''
    // Somebody who has just written a guide does not expect that a build cannot see it yet.
    const later =
      base !== undefined && !('problem' in guideFor(readGuides(root, env), chosen.name, step))
    throw new GuideProblem(
      `${guide.problem}${from}`,
      EXIT.refused,
      later
        ? `commit ${GUIDES_FOLDER}/${chosen.name} first, because a build reads the guides of the commit that it starts from.`
        : 'correct it, or choose another one with wl config set guides or --guide. wl guides lists them.',
    )
  }
  return {
    ...guide,
    ...{ step, hash: sha256(guide.text), reader: who },
    ...(chosen.unknown ? { unknownModel: true as const } : {}),
  }
}

/** Writes the guide where the step reads it, and records it once. Returns its path. */
export function handGuide(
  { root, store }: Pick<Place, 'root' | 'store'>,
  { id, slug }: { id: string; slug: string },
  { step, text, kept, reader, name, source, hash, file }: PickedGuide,
): string {
  const path = join(workFolder(root, slug), GUIDE_FILE)
  const there = lstatSync(path, { throwIfNoEntry: false })
  // Only the link goes: writing through it would change a file somewhere else.
  if (there?.isSymbolicLink()) unlinkSync(path)
  else if (there && !there.isFile())
    throw new CliError(
      'The guide in the work folder must be a regular file.',
      EXIT.refused,
      `remove ${path} and run the command again.`,
    )
  writeFileSync(path, `${text}\n`)
  if (kept || !isStep(step)) return path
  writeRunFile(store, id, textFile(step), text)
  appendEvent(store, id, root, {
    type: 'guide.given',
    ...{ step, name, source, hash },
    ...(file ? { file } : {}),
    ...(reader.client ? { client: reader.client } : {}),
    ...(reader.model ? { model: reader.model } : {}),
  })
  return path
}

/** What the start of a step prints, for a person and for a program. */
export function guideStart(
  path: string,
  { name, source, hash, file, unknownModel }: PickedGuide,
  /** The path as this step can open it. */
  shown: string,
): { line: string; payload: Value<typeof startGuide> } {
  return {
    line: `Guide: ${shown} (${name})${unknownModel ? '. The client does not say which model answers, so only a guide for every model applies.' : ''}`,
    payload: {
      ...{ path, name, source, hash },
      ...(file ? { file } : {}),
      ...(unknownModel ? { unknownModel } : {}),
    },
  }
}
