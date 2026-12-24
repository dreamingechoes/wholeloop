// Drive the fixture by observed phases so a reply can never stand in for a recorded approval (#304).
import { execFileSync } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { ADAPTERS } from '../../adapters/index.js'
import { appSensitivityEvidence, sensitivityEvidence } from '../../src/build/sensitivity.js'
import type { JsonOutput } from '../../src/contracts/output.js'
import { skillTraceRoots } from '../../src/install/skills.js'
import { criterionLines, parseCriterion } from '../../src/plan/criteria.js'
import { parseSpec } from '../../src/plan/spec.js'
import { atOnce } from '../../src/shared/at-once.js'
import { runTurn } from '../../src/shared/headless.js'
import { readRun, readRunFile } from '../../src/state/store.js'
import { standaloneRun } from './autonomy.js'
import { seededBrief, seededBriefReport } from './brief.js'
import { factorySmoke, type StepModels } from './factory.js'
import { prepareFixture, SLUG } from './fixture.js'
import { INITIATIVE, initiativeSmoke, SmokeStop } from './initiative.js'
import { smokeOrigins } from './origins.js'
import { REVIEW_SLUG, reviewSmoke } from './review.js'
import { CASES, type Seeded, seededReport, seededReview } from './seeded.js'

const IDEA =
  'Collapse repeated spaces in task titles, keep trimming the ends, and leave tabs unchanged.'
const USAGE =
  'npm run smoke -- --client <claude|opencode> [--model <model>] [--autonomy|--factory [--build-model <model>] [--review-model <model>]|--seeded [--angles|--minimum <n> [--build-model <model>]] --review-model <model>|--brief --review-model <model>|--flow <change|initiative>] --confirm [--out <directory>]'

export type SmokeClient = 'claude' | 'opencode'
export type Fixture = ReturnType<typeof prepareFixture>
type Run = NonNullable<ReturnType<Fixture['status']>>
type Cost = Extract<JsonOutput<'wholeloop/cost@1'>, { slug: string }>
export interface Step {
  name: string
  phase: string
  actions: string[]
  chained?: boolean
  stop?: string
  sensitivity?: string[]
  /** Criteria the spec checked by app command, with what the attempt recorded (#411). */
  appCriteria?: string[]
}

export async function main(argv: string[]): Promise<number> {
  const { values } = parseArgs({
    args: argv,
    options: {
      client: { type: 'string' },
      model: { type: 'string' },
      'build-model': { type: 'string' },
      'review-model': { type: 'string' },
      seeded: { type: 'boolean' },
      angles: { type: 'boolean' },
      minimum: { type: 'string' },
      brief: { type: 'boolean' },
      confirm: { type: 'boolean' },
      autonomy: { type: 'boolean' },
      factory: { type: 'boolean' },
      flow: { type: 'string' },
      out: { type: 'string' },
    },
  })
  if (!values.confirm) {
    console.error(`Refusing to run the smoke test: it spends client quota. Use ${USAGE}.`)
    return 3
  }
  const client = values.client
  const models: StepModels = { build: values['build-model'], review: values['review-model'] }
  const modes = [values.factory, values.autonomy, values.seeded, values.brief].filter(
    Boolean,
  ).length
  const seeded = values.seeded || values.brief
  // Each flow has its own fixture, so one can be observed, or tested, without the other.
  const flows = values.flow === undefined ? ['change', 'initiative'] : [values.flow]
  if (
    modes > 1 ||
    (values.flow !== undefined && (modes || !/^(?:change|initiative)$/.test(values.flow))) ||
    (models.build && !values.factory && !values.minimum) ||
    (models.review && !values.factory && !seeded) ||
    (seeded && !models.review) ||
    ((values.angles || values.minimum) && !values.seeded) ||
    (values.angles && values.minimum)
  ) {
    console.error(`Use ${USAGE}.`)
    return 2
  }
  if (client !== 'claude' && client !== 'opencode') {
    console.error(`Use ${USAGE}.`)
    return 2
  }
  // The installed skill path and the external-directory allow rule must use the same path.
  const work = realpathSync(mkdtempSync(join(tmpdir(), 'wl-smoke-')))
  const out = resolve(values.out ?? join(work, 'report'))
  if (values.seeded && models.review) {
    const reviewer = models.review
    const { angles, minimum } = values
    const options = { angles, minimum, build: models.build }
    // Each review with angles starts four clients, and every client is a large program.
    const done = new Map<string, Seeded>()
    await atOnce(CASES, angles || minimum ? 2 : 4, async (name) => {
      done.set(name, await seededReview(join(work, name), name, client, reviewer, options))
    })
    const results = CASES.flatMap((name) => done.get(name) ?? [])
    mkdirSync(out, { recursive: true })
    writeFileSync(join(out, 'seeded.md'), seededReport(reviewer, results))
    console.log(`Seeded review report: ${join(out, 'seeded.md')}`)
    return results.every(({ finished }) => finished) ? 0 : 1
  }
  if (values.brief && models.review) {
    const checked = await seededBrief(join(work, 'brief'), client, models.review)
    mkdirSync(out, { recursive: true })
    writeFileSync(join(out, 'brief.md'), seededBriefReport(models.review, checked))
    console.log(`Seeded brief report: ${join(out, 'brief.md')}`)
    return checked.problem ? 1 : 0
  }
  const steps: Step[] = []
  let cost: Cost | undefined
  let phase = 'none'
  let stopped: string | undefined
  let version = 'unknown version'
  const model = values.model
  const origins = await smokeOrigins()
  let clientStore = 'unavailable'
  // Both flows report the client that they ran with, and either can be the only one.
  const observeClient = (fixture: Fixture) => {
    clientStore = fixture.clientStore
    version = execFileSync(client, ['--version'], {
      cwd: fixture.project,
      env: fixture.env,
      encoding: 'utf8',
    }).trim()
  }
  const changeFlow = async () => {
    const fixture = prepareFixture(process.cwd(), work, client, model, undefined, models)
    fixture.env.WL_SMOKE_PREVIEW = origins.preview
    fixture.env.WL_SMOKE_SITE = origins.site
    fixture.wl('config', 'set', 'site', origins.site)
    fixture.saveSetup()
    observeClient(fixture)
    try {
      if (values.factory) {
        await factorySmoke(fixture, client, model, steps, 0.25, models)
        phase = 'draft'
      } else if (values.autonomy) await standaloneRun(fixture, client, model, steps)
      else await smoke(client, fixture, work, steps, model)
    } finally {
      const state = fixture.status()
      if (!values.factory) phase = state?.phase ?? 'none'
      else if (phase !== 'draft') phase = steps.at(-1)?.phase ?? 'none'
      if (state) cost = JSON.parse(fixture.wl('cost', state.slug, '--json')) as Cost
    }
  }
  try {
    if (flows.includes('change')) await changeFlow()
  } catch (error) {
    stopped = error instanceof SmokeStop ? error.message : 'Fixture setup or inspection failed.'
    if (!(error instanceof SmokeStop))
      console.error(error instanceof Error ? error.message : String(error))
  }
  const reviewSteps: Step[] = []
  let reviewPhase = 'none'
  let reviewStopped: string | undefined
  let reviewCost: Cost | undefined
  if (values.factory) {
    try {
      const fixture = prepareFixture(
        process.cwd(),
        join(work, 'review'),
        client,
        model,
        undefined,
        models,
      )
      try {
        await reviewSmoke(fixture, client, model, reviewSteps, models)
        reviewPhase = 'repaired'
      } finally {
        const state = fixture.status(REVIEW_SLUG)
        if (state) reviewCost = JSON.parse(fixture.wl('cost', state.slug, '--json')) as Cost
        if (reviewPhase !== 'repaired') reviewPhase = reviewSteps.at(-1)?.phase ?? 'none'
      }
    } catch (error) {
      reviewStopped =
        error instanceof SmokeStop ? error.message : 'Review fixture setup or inspection failed.'
      if (!(error instanceof SmokeStop))
        console.error(error instanceof Error ? error.message : String(error))
    }
  }
  const initiativeSteps: Step[] = []
  let initiativePhase = 'none'
  let initiativeCost: Cost | undefined
  let initiativeStopped: string | undefined
  const initiativeFlow = async () => {
    const isolated = join(work, 'initiative')
    const fixture = prepareFixture(process.cwd(), isolated, client, model)
    if (!flows.includes('change')) observeClient(fixture)
    copyFileSync('measure/smoke/initiative.md', join(fixture.project, 'smoke-plan.md'))
    try {
      await initiativeSmoke(
        fixture,
        isolated,
        sessionTurns(client, fixture, isolated, initiativeSteps, model),
        initiativeSteps,
      )
    } finally {
      const state = fixture.status(INITIATIVE)
      initiativePhase = state?.learned?.decision === 'keep' ? 'learned' : (state?.phase ?? 'none')
      if (state) initiativeCost = JSON.parse(fixture.wl('cost', state.slug, '--json')) as Cost
    }
  }
  try {
    if (flows.includes('initiative')) await initiativeFlow()
  } catch (error) {
    initiativeStopped =
      error instanceof SmokeStop ? error.message : 'Initiative fixture setup or inspection failed.'
    if (!(error instanceof SmokeStop))
      console.error(error instanceof Error ? error.message : String(error))
  } finally {
    origins.close()
  }
  const main = model ?? 'client default'
  const named =
    models.build || models.review
      ? [
          models.build ? `${main} to plan, ${models.build} to build` : `${main} to plan and build`,
          ...(models.review ? [`${models.review} to review`] : []),
        ].join(', ')
      : model
  mkdirSync(out, { recursive: true })
  const path = join(out, 'smoke.md')
  writeFileSync(
    path,
    [
      ...(flows.includes('change')
        ? [
            report(
              values.factory ? 'Factory' : 'Standalone',
              `${client} (${version})`,
              named,
              clientStore,
              steps,
              phase,
              cost,
              stopped,
              values.factory
                ? 'Reached two draft pull requests across a killed watch and its replacement, one after a scripted answer.'
                : values.autonomy
                  ? 'Reached the policy endpoint at a draft pull request.'
                  : undefined,
            ),
          ]
        : []),
      ...(values.factory
        ? [
            report(
              'Review',
              `${client} (${version})`,
              named,
              clientStore,
              reviewSteps,
              reviewPhase,
              reviewCost,
              reviewStopped,
              'Reviewed a pinned fixture pull request and repaired its failed required check on the same branch.',
            ),
          ]
        : []),
      ...(flows.includes('initiative')
        ? [
            report(
              'Initiative',
              `${client} (${version})`,
              model,
              clientStore,
              initiativeSteps,
              initiativePhase,
              initiativeCost,
              initiativeStopped,
            ),
          ]
        : []),
    ].join('\n'),
  )
  console.log(`Smoke report: ${path}`)
  return stopped ||
    reviewStopped ||
    initiativeStopped ||
    (values.factory && reviewPhase !== 'repaired') ||
    (flows.includes('change') &&
      phase !== (values.factory ? 'draft' : values.autonomy ? 'in review' : 'learned')) ||
    (flows.includes('initiative') && initiativePhase !== 'learned') ||
    [...steps, ...initiativeSteps].some((step) => step.chained === false)
    ? 1
    : 0
}

function sessionTurns(
  client: SmokeClient,
  fixture: Fixture,
  work: string,
  steps: Step[],
  model?: string,
) {
  let session: string | undefined
  const seenAttempts = new Set<string>()
  return async (name: string, prompt: string, expected: string, slug = SLUG): Promise<Run> => {
    const log = join(work, `turn-${steps.length + 1}.jsonl`)
    console.error(`Smoke: ${name}`)
    const adapter = ADAPTERS[client]
    if (!adapter) throw new SmokeStop(`No adapter for ${client}.`)
    const invocation = adapter.headless.start({ prompt, session, model })
    const result = await runTurn(client, invocation.args, fixture.project, {
      ...fixture.env,
      ...invocation.env,
      WL_SMOKE_COMMAND_LOG: log,
    })
    const observed = adapter.headless.trace(result.output, {
      cwd: fixture.project,
      roots: [
        fixture.store,
        ...skillTraceRoots(adapter, {
          home: fixture.env.HOME || homedir(),
          env: fixture.env,
          root: fixture.project,
        }),
      ],
    })
    const state = fixture.status(slug)
    const attempt = state?.lastCheck
    const attemptKey = attempt && `${state.id}:${attempt.attempt}`
    const sensitivity =
      attemptKey && !seenAttempts.has(attemptKey)
        ? (attempt.criteria?.flatMap((criterion) => [
            ...(criterion.sensitivity ?? []).map(sensitivityEvidence),
            ...(criterion.appSensitivity ?? []).map(appSensitivityEvidence),
          ]) ?? [])
        : []
    // Whether the model chose an app criterion is reported, never required.
    const appCriteria =
      attemptKey && !seenAttempts.has(attemptKey)
        ? criterionLines(
            parseSpec(readRunFile(fixture.store, state.id, 'spec.md') ?? '').sections.get(
              'Acceptance criteria',
            ) ?? '',
          ).flatMap((line) => {
            const parsed = parseCriterion(line)
            if (!parsed?.checks.some((check) => check.kind === 'app')) return []
            const recorded = attempt.criteria?.find((result) => result.text === parsed.text)
            return [
              `${parsed.text}: ${recorded ? `${recorded.status}, ${recorded.evidence}` : 'no recorded result'}`,
            ]
          })
        : []
    if (attemptKey && (sensitivity.length || appCriteria.length)) seenAttempts.add(attemptKey)
    session = observed.session ?? session ?? state?.lastSession?.id
    const actions = (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : []).map(
      (line) => {
        const { args, code, message } = JSON.parse(line) as {
          args: string[]
          code: number
          message?: string
        }
        return `wl ${args.join(' ')} (exit ${code}${code === 3 ? ', refused' : ''})${code === 3 && message ? `\n${message}` : ''}`
      },
    )
    steps.push({
      name,
      phase: state?.phase ?? 'none',
      ...(sensitivity.length ? { sensitivity } : {}),
      ...(appCriteria.length ? { appCriteria } : {}),
      actions: observed.commands.length
        ? observed.commands
            .map(({ command, refused }) => {
              if (refused) return `${command} (permission refused)`
              if (!command.startsWith('wl ')) return command
              const pos = actions.findIndex((entry) => entry.startsWith(`${command} (`))
              return pos < 0 ? command : (actions.splice(pos, 1)[0] ?? command)
            })
            .concat(actions)
        : actions,
    })
    if (result.error || observed.error)
      throw new SmokeStop(`${name}: ${observed.error ?? result.error}`)
    if (!session) throw new SmokeStop(`${name}: the client returned no session ID to resume.`)
    if (!state) throw new SmokeStop(`${name}: no run was recorded. Expected ${expected}.`)
    return state
  }
}

export type SmokeTurn = ReturnType<typeof sessionTurns>

async function smoke(
  client: SmokeClient,
  fixture: Fixture,
  work: string,
  steps: Step[],
  model?: string,
) {
  const invoke = (skill: string, args: string) => ADAPTERS[client]?.invoke(skill, args) ?? ''
  const events = (state: Run) => readRun(fixture.store, state.id)
  const turn = sessionTurns(client, fixture, work, steps, model)
  let state = await turn(
    'Plan',
    invoke(
      'wl-plan',
      `${IDEA} Use the slug ${SLUG}. Include an acceptance criterion checked by test "collapses repeated spaces" and add that regression test during the build. Include one Success criterion checked by command "curl -fsS ${fixture.env.WL_SMOKE_SITE}/titles".`,
    ),
    'a plan awaiting approval',
  )
  if (state.phase !== 'planning')
    throw new SmokeStop('Plan: expected the spec to await a scripted reply.')
  state = await turn(
    'Approve the spec and build',
    'I approve the spec as written. Continue as wl directs.',
    'a checked build awaiting review',
  )
  const approve = events(state).find((event) => event.type === 'plan.approved')
  if (approve?.type !== 'plan.approved' || approve.heard !== 'yes')
    throw new SmokeStop('Plan: the scripted reply was not confirmed in the client record.')
  const chained = state.phase === 'building' && state.lastCheck?.passed === true
  const buildTurn = steps.at(-1)
  if (buildTurn) buildTurn.chained = chained
  if (state.phase === 'approved' || (state.phase === 'building' && !state.lastCheck))
    state = await turn(
      'Continue the build',
      invoke('wl-build', state.slug),
      'a checked build awaiting review',
    )
  if (state.phase !== 'building' || !state.lastCheck?.passed)
    throw new SmokeStop('Build: expected passing checks and a stop for result approval.')

  state = await turn(
    'Approve the result and open the pull request',
    'I approve the build. Commit it and open its draft pull request.',
    'a draft pull request',
  )
  if (state.phase !== 'in review' || !state.pr)
    throw new SmokeStop('Pull request: expected a recorded draft after the scripted review reply.')

  state = await turn(
    'Rehearse Success',
    `Run wl learn ${SLUG} --rehearse on its fixture preview and stop.`,
    'a recorded preview rehearsal',
  )
  if (
    !events(state).some(
      (event) =>
        event.type === 'success.rehearsed' &&
        event.success.some((check) => check.status === 'passed'),
    )
  )
    throw new SmokeStop('Rehearsal: expected a passing Success check against the fixture preview.')

  fixture.merge()
  steps.push({
    name: 'Script the fixture merge',
    phase: 'in review',
    actions: ['Merged the build into the local origin.'],
  })
  state = await turn(
    'Release',
    'I merged the fixture pull request. Record the release.',
    'a released run awaiting the observation window',
  )
  if (state.phase !== 'released')
    throw new SmokeStop('Release: expected the local merge to be recorded.')
  const releaseTurn = steps.at(-1)
  if (releaseTurn) releaseTurn.stop = 'Release waits for the observation window.'
  if (events(state).some((event) => event.type === 'learn.checked'))
    throw new SmokeStop('Release: learn started before the scripted observation window closed.')
  state = await turn(
    'Check Success after the scripted observation window',
    invoke('wl-learn', `${state.slug} The fixture observation window has elapsed.`),
    'Success checks before the learn decision',
  )
  if (state.phase !== 'released' || !events(state).some((event) => event.type === 'learn.checked'))
    throw new SmokeStop('Learn: expected checks and a stop for the scripted decision.')

  state = await turn(
    'Record the learn decision',
    'I decide keep. The checked title change is useful.',
    'a recorded keep decision',
  )
  const learned = events(state).find((event) => event.type === 'learn.recorded')
  if (learned?.type !== 'learn.recorded' || learned.heard !== 'yes' || learned.decision !== 'keep')
    throw new SmokeStop(
      'Learn: the expected scripted reply was not confirmed in the client record.',
    )
}

const inline = (value: string) =>
  value
    .replace(/(Bearer\s+|[?&](?:token|key)=)\S+/gi, '$1<hidden>')
    .replaceAll(/[\r\n]/g, ' ')
    .replaceAll('`', "'")
    .replace(/(?<![\w./])(?:\/private)?\/(?:tmp|var|Users|home)\/[^\s"']+/g, '<fixture path>')

export function report(
  scenario: string,
  version: string,
  model: string | undefined,
  clientStore: string,
  steps: Step[],
  phase: string,
  cost?: Cost,
  stopped?: string,
  success = 'Reached the recorded learn decision.',
) {
  const chained = steps.filter((step) => step.chained !== undefined)
  return [
    `## ${scenario} smoke run`,
    '',
    scenario === 'Factory'
      ? `Client: ${inline(version)}. The queue, origin and pull requests were fixtures.`
      : scenario === 'Review'
        ? `Client: ${inline(version)}. The initial draft and local review finding were scripted; the native client attempted the CI follow-up.`
        : `Client: ${inline(version)}. The answers, review and merge were scripted on the fixture project.`,
    `Model: ${model ? inline(model) : 'client default'}. Client store: ${clientStore}.`,
    ...(scenario === 'Initiative'
      ? [
          'Preview rehearsal: not applicable. The initiative fixture measures a local rollout and has no preview deployment.',
        ]
      : []),
    '',
    `Final phase: ${phase}. ${stopped ? `Stopped: ${inline(stopped)}` : success}`,
    `Chaining: ${chained.length && chained.every((step) => step.chained) ? (scenario === 'Standalone' ? 'spec approval led straight to the build' : 'slice approvals led to their builds and the last slice led to rollout') : 'see the observed stops below'}.`,
    `App criteria: ${steps.some((step) => step.appCriteria?.length) ? 'used, with the results below' : 'none in the recorded specs'}.`,
    '',
    ...steps.flatMap(
      ({ name, phase: observed, actions, chained: followed, stop, sensitivity, appCriteria }) => [
        `### ${name}`,
        '',
        `Stopped at ${observed}.${stop ? ` ${stop}` : ''}${followed === undefined ? '' : followed ? ' Continued as directed.' : ' Needed another prompt.'}`,
        ...(actions.length
          ? actions.flatMap((action) => {
              const [command, ...message] = action.split('\n')
              return [`- ${inline(command ?? '')}`, ...message.map((line) => `  - ${inline(line)}`)]
            })
          : ['- No shell commands observed.']),
        ...(sensitivity?.length
          ? ['', 'Recorded test sensitivity:', ...sensitivity.map((line) => `- ${inline(line)}`)]
          : []),
        ...(appCriteria?.length
          ? ['', 'App criteria:', ...appCriteria.map((line) => `- ${inline(line)}`)]
          : []),
        '',
      ],
    ),
    ...(scenario === 'Factory'
      ? []
      : [
          '### Cost from `wl cost`',
          '',
          ...(cost
            ? cost.steps.map(
                ({ step, seconds, tokens, toolCalls }) =>
                  `- ${step}: ${seconds}s, ${tokens?.output ?? 'unknown'} output tokens, ${toolCalls ?? 'unknown'} tool calls.`,
              )
            : ['No cost was recorded.']),
        ]),
    '',
  ].join('\n')
}
