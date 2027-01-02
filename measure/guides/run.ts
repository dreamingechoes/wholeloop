// Plans and builds four small tasks with each guide, and reads the result with checks that the model
// never sees, so a guide ships for what it does and not for how it sounds (#584).
import { execFileSync, spawnSync } from 'node:child_process'
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { ADAPTERS } from '../../adapters/index.js'
import { measure as tokensOf } from '../../src/cost/steps.js'
import { git } from '../../src/shared/git.js'
import { readReviews } from '../../src/state/reviews.js'
import { listRuns } from '../../src/state/runs.js'
import { prepareFixture } from '../smoke/fixture.js'
import type { SmokeClient } from '../smoke/run.js'
import { conditions, type Run, ships, type Totals, totals } from './rule.js'

const USAGE =
  'npm run measure:guides -- --client <claude|opencode> --review <model> [--small <model>] [--large <model>] [--task <name>] [--out <directory>] --confirm'
const HERE = 'measure/guides'
export const TASKS = ['shared-rule', 'long-list', 'error-cases', 'own-conventions'] as const
const GUIDE = { small: 'short', large: 'detailed' } as const
const ATTEMPTS = 2
/** What a reviewer looks for that a hidden check cannot count. */
const ANGLES = 'correctness,guidelines,tests'

interface Case {
  task: (typeof TASKS)[number]
  size: Run['size']
  guide: string
  model: string
  attempt: number
}
const nameOf = ({ task, size, guide, attempt }: Case) => `${size}-${task}-${guide}-${attempt}`

/** The hidden checks of a task over a checkout, one by one. */
export function hiddenChecks(task: string, project: string) {
  const file = join(HERE, 'tasks', task, 'hidden', 'hidden.test.cjs')
  const { NODE_TEST_CONTEXT: _, ...env } = process.env
  const { stdout } = spawnSync(process.execPath, ['--test', '--test-reporter=tap', file], {
    encoding: 'utf8',
    env: { ...env, PROJECT: project },
  })
  const results = [...stdout.matchAll(/^(not )?ok \d+ - (.+)$/gm)].map(([, not, name = '']) => ({
    name,
    passed: !not,
  }))
  // A change that cannot be loaded fails the file, and with it everything that the file checks.
  const loaded = results.length > 1
  return {
    passed: loaded ? results.filter(({ passed }) => passed).length : 0,
    checks: CHECKS[task as Case['task']],
    failed: loaded
      ? results.filter(({ passed }) => !passed).map(({ name }) => name)
      : ['The change could not be loaded.'],
  }
}
const CHECKS = { 'shared-rule': 4, 'long-list': 4, 'error-cases': 6, 'own-conventions': 4 }

/** Read from the sessions, because wl cost has no row for a turn that recorded nothing. */
function spent(
  { env, project }: Pick<ReturnType<typeof prepareFixture>, 'env' | 'project'>,
  client: string,
  turns: readonly { session?: { id: string } }[],
) {
  const context = { home: env.HOME || homedir(), env, root: project }
  const ids = new Set(turns.flatMap(({ session }) => session?.id ?? []))
  const read = [...ids].map((id) => ADAPTERS[client]?.readSession?.(id, context) ?? null)
  if (!read.length || read.some((entries) => !entries)) return null
  const all = { from: 0, to: Number.MAX_SAFE_INTEGER }
  return read.reduce(
    (sum, entries) => {
      const { tokens } = tokensOf(entries ?? [], all)
      return {
        input: sum.input + tokens.input + tokens.cacheRead + tokens.cacheWrite,
        output: sum.output + tokens.output,
      }
    },
    { input: 0, output: 0 },
  )
}

async function measure(
  work: string,
  one: Case,
  client: SmokeClient,
  reviewer: string,
): Promise<Run> {
  mkdirSync(work, { recursive: true })
  const { task, guide, model } = one
  const f = prepareFixture(process.cwd(), work, client, model, undefined, { review: reviewer })
  for (const name of ['server.js', 'titles.js', 'titles.test.js', 'README.md', 'package.json'])
    f.git('rm', '-q', '--ignore-unmatch', name)
  f.git('rm', '-q', '--cached', '.wholeloop/config.json')
  writeFileSync(join(f.project, '.wholeloop', 'config.json'), '{}\n')
  const folder = join(HERE, 'tasks', task)
  cpSync(join(folder, 'project'), f.project, { recursive: true })
  if (guide !== 'standard')
    cpSync(join(HERE, 'candidates', guide), join(f.store, 'guides', guide), { recursive: true })
  for (const [key, value] of [
    ['run-client', client],
    ['run-model', model],
    ['guides', `*=${guide}`],
  ] as const)
    await f.scripted('config', 'set', key, value, '--user')
  await f.scripted('config', 'set', 'approvals', 'spec')
  f.saveSetup()
  await f.scripted(
    ...[
      'policy',
      'grant',
      '--without-walls',
      '--until',
      'built',
      '--points',
      'spec',
      '--questions',
      'model',
    ],
    ...['--kinds', 'feat,fix', '--attempts', '4', '--runs', '1', '--max-diff', '1000'],
    ...['--tokens', '400000,400000', '--hours', '3,3'],
  )
  const started = Date.now()
  const idea = readFileSync(join(folder, 'idea.txt'), 'utf8').trim()
  const planned = await f.command(['run', '--idea', idea, '--type', 'feat', '--json'])
  writeFileSync(join(work, 'plan.json'), planned.output)
  const { slug } = listRuns(f.store)[0] ?? {}
  if (!slug) throw new Error(`${nameOf(one)}: no run was recorded.\n${planned.output}`)
  // The script approves every spec that wl accepts, as it is. A review would correct what the guide
  // let through, and the comparison is about that.
  const approved = await f.command(['plan', 'approve', slug])
  if (approved.code === 0)
    writeFileSync(join(work, 'build.json'), (await f.command(['run', slug, '--json'])).output)
  const seconds = Math.round((Date.now() - started) / 1000)
  const [run] = listRuns(f.store)
  if (!run) throw new Error(`${nameOf(one)}: the run was lost.`)
  const finished = Boolean(run.committedTree)
  const tokens = spent(f, client, run.headless?.turns ?? [])
  const checkout = run.worktree ? resolve(f.project, run.worktree) : null
  const hidden = hiddenChecks(task, checkout && existsSync(checkout) ? checkout : f.project)
  let serious: number | null = null
  let findings: number | null = null
  if (finished && run.branch) {
    writeFileSync(join(work, 'change.diff'), git(f.project, ['diff', 'main', run.branch]))
    // The same reader for every guide. It sees a branch, and nothing says how it was built.
    const review = await f.command([
      ...['review', 'run', run.branch, '--angles', ANGLES],
      ...['--client', client, '--model', reviewer, '--json'],
    ])
    writeFileSync(join(work, 'review.json'), review.output)
    const { angles } = readReviews(f.store, realpathSync(f.project)).at(-1) ?? {}
    if (angles?.length && angles.every(({ score }) => typeof score === 'number')) {
      const counted = angles.flatMap((angle) =>
        angle.findings.filter(
          ({ level, verdict, apart }) => level !== 'minor' && verdict !== 'refuted' && !apart,
        ),
      )
      findings = counted.length
      serious = counted.filter(({ level }) => level === 'serious').length
    }
  }
  return {
    ...one,
    finished,
    stop: finished ? 'built' : (run.headless?.stop?.message ?? 'No stop was recorded.'),
    ...hidden,
    ...{ serious, findings, seconds },
    input: tokens?.input ?? null,
    output: tokens?.output ?? null,
  }
}

const number = (value: number | null) => (value === null ? 'unknown' : value.toLocaleString('en'))

export function report(runs: readonly Run[], versions: readonly string[]): string {
  const row = (cells: readonly (string | number)[]) => `| ${cells.join(' | ')} |`
  const summary = (label: string, sum: Totals) =>
    row([
      ...[label, `${sum.finished} of ${sum.runs}`, `${sum.passed} of ${sum.checks}`],
      ...[number(sum.serious), number(sum.findings), number(sum.input), number(sum.output)],
      `${Math.round(sum.seconds / 60)} min`,
    ])
  const HEAD = [
    row(['', 'Finished', 'Hidden checks', 'Serious', 'Findings', 'Input', 'Output', 'Time']),
    row(Array(8).fill('---')),
  ]
  const lines = ['# Guides, measured', '', ...versions.map((line) => `- ${line}`)]
  for (const size of ['small', 'large'] as const) {
    const all = runs.filter((run) => run.size === size)
    if (!all.length) continue
    const name = GUIDE[size]
    const of = (guide: string) => totals(all.filter((run) => run.guide === guide))
    const found = conditions(name, of(name), of('standard'))
    lines.push(
      ...['', `## ${name} against standard, with ${all[0]?.model}`, '', ...HEAD],
      ...[summary(name, of(name)), summary('standard', of('standard')), ''],
      ...found.map(({ says, met }) => `- ${met ? 'Yes' : 'No'}: ${says}.`),
      ...['', ships(found) ? `**${name} meets its rule.**` : `**${name} does not meet its rule.**`],
    )
  }
  lines.push('', '## Every run', '')
  lines.push(
    row(['Run', 'Result', 'Hidden checks', 'Serious', 'Findings', 'Input', 'Output', 'Time']),
    row(Array(8).fill('---')),
    ...runs.map((run) =>
      row([
        `${run.task}, ${run.guide}, ${run.size}, ${run.attempt}`,
        run.finished ? 'built' : (run.stop.replaceAll('|', '/').split('\n')[0] ?? '').slice(0, 90),
        `${run.passed} of ${run.checks}${run.failed.length ? `. Failed: ${run.failed.join('; ')}` : ''}`,
        ...[number(run.finished ? run.serious : null), number(run.finished ? run.findings : null)],
        ...[number(run.input), number(run.output), `${run.seconds}s`],
      ]),
    ),
  )
  return `${lines.join('\n')}\n`
}

export async function main(args: string[]): Promise<number> {
  const { values } = parseArgs({
    args,
    options: {
      ...{ client: { type: 'string' }, review: { type: 'string' }, small: { type: 'string' } },
      ...{ large: { type: 'string' }, task: { type: 'string', multiple: true } },
      ...{ confirm: { type: 'boolean' }, out: { type: 'string' } },
    },
  })
  const { client, review } = values
  if (!values.confirm) {
    console.error(`Refusing to run the measurement: it spends client quota. Use ${USAGE}.`)
    return 3
  }
  const tasks = TASKS.filter((name) => !values.task || values.task.includes(name))
  if (
    (client !== 'claude' && client !== 'opencode') ||
    !review ||
    (!values.small && !values.large) ||
    !tasks.length
  ) {
    console.error(`Use ${USAGE}.`)
    return 2
  }
  const out = resolve(values.out ?? mkdtempSync(join(tmpdir(), 'wl-guides-')))
  mkdirSync(out, { recursive: true })
  const cases = Array.from({ length: ATTEMPTS }, (_, index) => index + 1).flatMap((attempt) =>
    tasks.flatMap((task) =>
      (['small', 'large'] as const).flatMap((size) => {
        const model = values[size]
        // Alternated, so that an hour in which the provider is slow does not fall on one guide.
        const guides = ['standard', GUIDE[size]]
        if (attempt % 2 === 0) guides.reverse()
        return model ? guides.map((guide): Case => ({ task, size, guide, model, attempt })) : []
      }),
    ),
  )
  for (const one of cases) {
    const file = join(out, `${nameOf(one)}.json`)
    // What was measured stays, so a stopped measurement goes on where it was.
    if (existsSync(file)) continue
    // Never inside the report: under a folder with a package.json, Node would read the fixture's
    // commands with the rules of that package.
    const work = realpathSync(mkdtempSync(join(tmpdir(), 'wl-guide-run-')))
    const run = await measure(work, one, client, review)
    writeFileSync(file, `${JSON.stringify(run, null, 2)}\n`)
    console.log(
      `${nameOf(one)}: ${run.finished ? 'built' : run.stop.split('\n')[0]}, ${run.passed} of ${run.checks} hidden checks, ${run.seconds}s`,
    )
  }
  const runs = readdirSync(out)
    .filter((name) => /^(small|large)-.*\.json$/.test(name))
    .sort()
    .map((name) => JSON.parse(readFileSync(join(out, name), 'utf8')) as Run)
  const version = execFileSync(client, ['--version'], { encoding: 'utf8' }).trim()
  writeFileSync(
    join(out, 'guides.md'),
    report(runs, [
      `Client: ${client} ${version}`,
      ...(values.small ? [`Small model: ${values.small}`] : []),
      ...(values.large ? [`Large model: ${values.large}`] : []),
      `Reviewer: ${review}, with the angles ${ANGLES.replaceAll(',', ', ')}`,
    ]),
  )
  console.log(`Report: ${join(out, 'guides.md')}`)
  return 0
}
