// The six steps of wl tour (#622). Each one runs the same commands as any other work and says what they
// recorded, so a change of the product that breaks one of them breaks the tour.
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { delimiter, dirname, join, resolve } from 'node:path'
import type { Io } from '../cli/io.js'
import { run as dispatch } from '../cli/run.js'
import type { TourStep } from '../contracts/tour.js'
import { standInHost } from '../hosts/stand-in.js'
import { startPlan } from '../plan/command.js'
import { specPath } from '../plan/workspace.js'
import { program } from '../shared/program.js'
import { withLocationEnv } from '../state/location.js'
import type { RunState } from '../state/project.js'
import { findRun } from '../state/runs.js'
import { readRun, setEventSession } from '../state/store.js'
import * as project from './project.js'

const { SLUG } = project

/** Something in wl changed and the tour does not know it. Nobody else can meet this. */
export class TourBroken extends Error {}

/** What the commands of the tour receive: nothing about the person, their client or their settings. */
function tourEnv(folder: string, env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const at = (name: string) => join(folder, name)
  return {
    // The code host of the tour goes first, so a real one is never asked.
    PATH: [at('bin'), dirname(process.execPath), env.PATH].filter(Boolean).join(delimiter),
    HOME: at('home'),
    TMPDIR: at('tmp'),
    LANG: 'C.UTF-8',
    WHOLELOOP_HOME: at('store'),
    WHOLELOOP_PROJECTS: at('projects'),
    WHOLELOOP_WORKSPACE: 'user',
    WHOLELOOP_LAST_READ_MS: '0',
    GIT_CONFIG_GLOBAL: at('gitconfig'),
    GIT_CONFIG_NOSYSTEM: '1',
  }
}

export interface Tour {
  folder: string
  env: NodeJS.ProcessEnv
  root: string
  /** Runs one wl command in the invented project, and expects this exit code. */
  wl(args: string[], code?: number): Promise<string>
  run(): RunState
  git(...args: string[]): void
  /** The pull request of the invented code host, after these changes to it. */
  pull(change?: Record<string, unknown>): Record<string, unknown>
}

export function openTour(folder: string, io: Io): Tour {
  const root = join(folder, 'titles')
  const env = tourEnv(folder, io.env)
  for (const name of ['bin', 'home', 'tmp', 'titles/.wholeloop'])
    mkdirSync(join(folder, name), { recursive: true })
  writeFileSync(
    join(folder, 'gitconfig'),
    '[user]\n\tname = wl tour\n\temail = tour@example.invalid\n[maintenance]\n\tauto = false\n[gc]\n\tauto = 0\n',
  )
  const pull = standInHost(join(folder, 'bin'))
  for (const [name, text] of Object.entries(project.FILES)) writeFileSync(join(root, name), text)
  const git = (...args: string[]) => {
    execFileSync(program('git', env), args, { cwd: root, env, stdio: 'pipe' })
  }
  git('init', '--quiet', '--initial-branch=main')
  git('add', '-A')
  git('commit', '--quiet', '-m', 'chore: start the invented project')
  git('init', '--quiet', '--bare', '--initial-branch=main', join(folder, 'origin.git'))
  git('remote', 'add', 'origin', join(folder, 'origin.git'))
  git('push', '--quiet', '-u', 'origin', 'main')
  return {
    folder,
    env,
    root,
    git,
    pull,
    async wl(args, code = 0) {
      const said: string[] = []
      const failed: string[] = []
      const ended = await dispatch(args, {
        cwd: root,
        env,
        out: (text) => said.push(text),
        err: (text) => failed.push(text),
      })
      if (ended !== code)
        throw new TourBroken(
          `wl ${args.join(' ')} ended with ${ended} and not with ${code}. ${failed.join('\n') || said.join('\n')}`,
        )
      return said.join('\n')
    },
    run() {
      const found = findRun(env.WHOLELOOP_HOME ?? '', root, SLUG)
      if (!found) throw new TourBroken('The work of the tour has no record.')
      return found
    },
  }
}

const build = (tour: Tour) => resolve(tour.root, tour.run().worktree ?? '.')

/** What the last recorded check of the build says, and never what the script says. */
function checked(tour: Tour) {
  const { lastCheck } = tour.run()
  const criteria = lastCheck?.criteria ?? []
  const failed = criteria.filter(({ status }) => status !== 'passed')
  return { passed: lastCheck?.passed === true, all: criteria.length, failed }
}

/** The decision of the policy in the last event of this kind, as wl policy report shows it. */
function decidedBy(tour: Tour, type: 'plan.approved' | 'build.committed'): string[] {
  const events = readRun(tour.env.WHOLELOOP_HOME ?? '', tour.run().id)
  const last = events.filter((event) => event.type === type).at(-1)
  const id = last && 'policy' in last ? last.policy?.id : undefined
  return id ? [`Nobody was asked. The policy of this tour approved it: ${id}.`] : []
}

export type Ask = (question: string) => Promise<boolean>

/** Every step in order. `ask` is null when nobody is there, and then a policy decides what it can. */
export async function* takeTour(tour: Tour, ask: Ask | null): AsyncGenerator<TourStep, boolean> {
  const { wl, env, root } = tour
  const by = ask ? [] : ['--by', 'policy']
  if (!ask)
    await wl([
      ...['policy', 'grant', '--until', 'draft', '--points', 'spec,result', '--kinds', 'fix'],
      ...['--attempts', '4', '--tokens', '1000,1000', '--hours', '1,1', '--expires', '1'],
    ])
  setEventSession(null)
  await withLocationEnv(env, async () => {
    const quiet = { cwd: root, env, out() {}, err() {} }
    await startPlan(['--type', 'fix', '--', SLUG, project.TASK.title], quiet, {
      tracker: project.TASK,
    })
    writeFileSync(specPath(root, SLUG), project.SPEC)
  })
  await wl(['plan', 'check', SLUG])
  const spec = `${project.TASK.title}. 2 criteria, each with its test.`
  if (ask) {
    yield { name: 'spec', lines: [spec] }
    if (!(await ask('Approve it?'))) return false
  }
  await wl(['plan', 'approve', SLUG, ...by])
  if (!ask) yield { name: 'spec', lines: [spec, ...decidedBy(tour, 'plan.approved')] }
  await wl(['build', 'start', SLUG])
  writeFileSync(join(build(tour), 'titles.js'), project.FLAWED)
  writeFileSync(join(build(tour), 'titles.test.js'), project.NEW_TESTS)
  await wl(['check', '--for', SLUG], 1)
  const first = checked(tour)
  // The commit is refused by wl, and the tour only says so once it was.
  const commit = ['build', 'commit', SLUG, '--message', 'fix(titles): collapse repeated spaces']
  await wl([...commit, ...by], 3)
  if (first.passed || tour.run().commit) throw new TourBroken('The first build was not refused.')
  yield {
    name: 'refused',
    lines: [
      'The model says: "Done, all tests pass."',
      `wl ran them: ${first.failed.length} of ${first.all} criteria failed, "${first.failed[0]?.text}".`,
      'Nothing was committed.',
    ],
  }
  writeFileSync(join(build(tour), 'titles.js'), project.CORRECT)
  await wl(['check', '--for', SLUG])
  const second = checked(tour)
  yield {
    name: 'built',
    lines: [
      `Corrected. wl ran them again: ${second.all - second.failed.length} of ${second.all} criteria passed.`,
    ],
  }

  // The review comes before the commit, as in wl run: a policy commits nothing without one.
  const found = 'Nothing says why tabs are kept, so the next change can remove them.'
  await wl(['policy', 'review', SLUG, '--finding', found])
  writeFileSync(join(build(tour), 'titles.js'), project.REVIEWED)
  await wl(['check', '--for', SLUG])
  await wl(['policy', 'review', SLUG])
  await wl([...commit, ...by])
  yield {
    name: 'reviewed',
    lines: [
      `1 problem found: "${found}"`,
      `Corrected. The checks ran again, and wl committed exactly what passed: ${tour.run().commit?.slice(0, 7)}.`,
      ...decidedBy(tour, 'build.committed'),
    ],
  }

  await wl(['pr', SLUG, '--no-wait'])
  const body = String(tour.pull().body)
  const shown = checked(tour).all
  const evidence = body.split('\n').filter((line) => line.startsWith('- [x] ')).length
  if (evidence < shown)
    throw new TourBroken('The draft does not show the evidence of each criterion.')
  yield {
    name: 'draft',
    lines: [`Its text is ready, with the evidence of its ${shown} criteria.`],
  }

  // A person merges, always. Here nobody would see it, so the script does.
  const { commit: head, branch } = tour.run()
  tour.git('merge', '--quiet', '--ff-only', branch ?? '')
  tour.git('push', '--quiet', 'origin', 'main')
  const merged = {
    state: 'MERGED',
    mergedAt: new Date().toISOString(),
    mergeCommit: { oid: head },
  }
  tour.pull(merged)
  await wl(['release', SLUG])
  await wl(['learn', SLUG, '--metric', project.METRIC, '--value', project.READING])
  const { success } = JSON.parse(await wl(['learn', SLUG, '--no-wait', '--json'])) as {
    success: { status: string }[]
  }
  if (success.some(({ status }) => status !== 'passed') || !success.length)
    throw new TourBroken('The number of the tour does not meet its target.')
  yield {
    name: 'result',
    lines: [
      `Merged and released. Seven days later, with an invented number: ${project.READING} of titles were edited by hand. The target was 5% or less.`,
      ...(ask ? [] : ['Only a person decides whether to keep it, so no policy did.']),
    ],
  }
  if (ask && (await ask('Keep it?')))
    await wl(['learn', SLUG, '--no-wait', '--decision', 'keep', '--note', 'It met its target.'])
  return true
}
