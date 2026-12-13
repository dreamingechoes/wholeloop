// Drive the fixture by observed phases so a reply can never stand in for a recorded approval (#304).
import { execFileSync } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { ADAPTERS } from '../../adapters/index.js'
import type { JsonOutput } from '../../src/contracts/output.js'
import { readRun } from '../../src/state/store.js'
import { headlessArgs, runTurn, type SmokeClient, trace } from './client.js'
import { prepareFixture, SLUG } from './fixture.js'
import { INITIATIVE, initiativeSmoke, SmokeStop } from './initiative.js'

const IDEA =
  'Collapse repeated spaces in task titles, keep trimming the ends, and leave tabs unchanged.'
const USAGE = 'npm run smoke -- --client <claude|opencode> --confirm [--out <directory>]'

export type Fixture = ReturnType<typeof prepareFixture>
type Run = NonNullable<ReturnType<Fixture['status']>>
type Cost = Extract<JsonOutput<'wholeloop/cost@1'>, { slug: string }>
export interface Step {
  name: string
  phase: string
  actions: string[]
  chained?: boolean
  stop?: string
}

export async function main(argv: string[]): Promise<number> {
  const { values } = parseArgs({
    args: argv,
    options: { client: { type: 'string' }, confirm: { type: 'boolean' }, out: { type: 'string' } },
  })
  if (!values.confirm) {
    console.error(`Refusing to run the smoke test: it spends client quota. Use ${USAGE}.`)
    return 3
  }
  const client = values.client
  if (client !== 'claude' && client !== 'opencode') {
    console.error(`Use ${USAGE}.`)
    return 2
  }
  const work = mkdtempSync(join(tmpdir(), 'wl-smoke-'))
  const out = resolve(values.out ?? join(work, 'report'))
  const steps: Step[] = []
  let cost: Cost | undefined
  let phase = 'none'
  let stopped: string | undefined
  let version = client as string
  try {
    const fixture = prepareFixture(process.cwd(), work, client)
    version = execFileSync(client, ['--version'], {
      cwd: fixture.project,
      env: fixture.env,
      encoding: 'utf8',
    }).trim()
    try {
      await smoke(client, fixture, work, steps)
    } finally {
      const state = fixture.status()
      phase = state?.phase ?? 'none'
      if (state) cost = JSON.parse(fixture.wl('cost', state.slug, '--json')) as Cost
    }
  } catch (error) {
    stopped = error instanceof SmokeStop ? error.message : 'Fixture setup or inspection failed.'
    if (!(error instanceof SmokeStop))
      console.error(error instanceof Error ? error.message : String(error))
  }
  const initiativeSteps: Step[] = []
  let initiativePhase = 'none'
  let initiativeCost: Cost | undefined
  let initiativeStopped: string | undefined
  try {
    const isolated = join(work, 'initiative')
    const fixture = prepareFixture(process.cwd(), isolated, client)
    copyFileSync('measure/smoke/initiative.md', join(fixture.project, 'smoke-plan.md'))
    try {
      await initiativeSmoke(
        fixture,
        isolated,
        sessionTurns(client, fixture, isolated, initiativeSteps),
        initiativeSteps,
      )
    } finally {
      const state = fixture.status(INITIATIVE)
      initiativePhase = state?.learned?.decision === 'keep' ? 'learned' : (state?.phase ?? 'none')
      if (state) initiativeCost = JSON.parse(fixture.wl('cost', state.slug, '--json')) as Cost
    }
  } catch (error) {
    initiativeStopped =
      error instanceof SmokeStop ? error.message : 'Initiative fixture setup or inspection failed.'
    if (!(error instanceof SmokeStop))
      console.error(error instanceof Error ? error.message : String(error))
  }
  mkdirSync(out, { recursive: true })
  const path = join(out, 'smoke.md')
  writeFileSync(
    path,
    [
      report('Standalone', version, steps, phase, cost, stopped),
      report(
        'Initiative',
        version,
        initiativeSteps,
        initiativePhase,
        initiativeCost,
        initiativeStopped,
      ),
    ].join('\n'),
  )
  console.log(`Smoke report: ${path}`)
  return stopped ||
    initiativeStopped ||
    phase !== 'learned' ||
    initiativePhase !== 'learned' ||
    [...steps, ...initiativeSteps].some((step) => step.chained === false)
    ? 1
    : 0
}

function sessionTurns(client: SmokeClient, fixture: Fixture, work: string, steps: Step[]) {
  let session: string | undefined
  return async (name: string, prompt: string, expected: string, slug = SLUG): Promise<Run> => {
    const log = join(work, `turn-${steps.length + 1}.jsonl`)
    console.error(`Smoke: ${name}`)
    const result = await runTurn(client, headlessArgs(client, prompt, session), fixture.project, {
      ...fixture.env,
      WL_SMOKE_COMMAND_LOG: log,
    })
    const observed = trace(result.output, client)
    const state = fixture.status(slug)
    session = observed.session ?? session ?? state?.lastSession?.id
    const actions = (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : []).map(
      (line) => {
        const { args, code } = JSON.parse(line) as { args: string[]; code: number }
        return `wl ${args.join(' ')} (exit ${code}${code === 3 ? ', refused' : ''})`
      },
    )
    steps.push({
      name,
      phase: state?.phase ?? 'none',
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
      throw new SmokeStop(`${name}: ${result.error ?? observed.error}.`)
    if (!session) throw new SmokeStop(`${name}: the client returned no session ID to resume.`)
    if (!state) throw new SmokeStop(`${name}: no run was recorded. Expected ${expected}.`)
    return state
  }
}

export type SmokeTurn = ReturnType<typeof sessionTurns>

async function smoke(client: SmokeClient, fixture: Fixture, work: string, steps: Step[]) {
  const invoke = (skill: string, args: string) => ADAPTERS[client]?.invoke(skill, args) ?? ''
  const events = (state: Run) => readRun(fixture.store, state.id)
  const turn = sessionTurns(client, fixture, work, steps)
  let state = await turn(
    'Plan',
    invoke('wl-plan', `${IDEA} Use the slug ${SLUG}.`),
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
    .replaceAll(/[\r\n]/g, ' ')
    .replaceAll('`', "'")
    .replace(/(?:\/private)?\/(?:tmp|var|Users|home)\/[^\s"']+/g, '<fixture path>')

function report(
  scenario: string,
  version: string,
  steps: Step[],
  phase: string,
  cost?: Cost,
  stopped?: string,
) {
  const chained = steps.filter((step) => step.chained !== undefined)
  return [
    `## ${scenario} smoke run`,
    '',
    `Client: ${inline(version)}. The answers, review and merge were scripted on the fixture project.`,
    '',
    `Final phase: ${phase}. ${stopped ? `Stopped: ${inline(stopped)}` : 'Reached the recorded learn decision.'}`,
    `Chaining: ${chained.length && chained.every((step) => step.chained) ? (scenario === 'Standalone' ? 'spec approval led straight to the build' : 'slice approvals led to their builds and the last slice led to rollout') : 'see the observed stops below'}.`,
    '',
    ...steps.flatMap(({ name, phase: observed, actions, chained: followed, stop }) => [
      `### ${name}`,
      '',
      `Stopped at ${observed}.${stop ? ` ${stop}` : ''}${followed === undefined ? '' : followed ? ' Continued as directed.' : ' Needed another prompt.'}`,
      ...(actions.length
        ? actions.map((action) => `- ${inline(action)}`)
        : ['- No shell commands observed.']),
      '',
    ]),
    '### Cost from `wl cost`',
    '',
    ...(cost
      ? cost.steps.map(
          ({ step, seconds, tokens, toolCalls }) =>
            `- ${step}: ${seconds}s, ${tokens?.output ?? 'unknown'} output tokens, ${toolCalls ?? 'unknown'} tool calls.`,
        )
      : ['No cost was recorded.']),
    '',
  ].join('\n')
}
