// wl pr start <branch>: the pull request of a branch that somebody wrote without wl (#592). Its checks
// run on the commit that will be proposed, and never on the files that happen to be on the disk.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import type { RunContext } from '../build/context.js'
import { UNABLE_NEXT } from '../check/report.js'
import { WORK_TYPES } from '../contracts/work-types.js'
import { hostFor } from '../hosts/index.js'
import { NO_CRITERIA } from '../outcome/document.js'
import { startWork } from '../outcome/start.js'
import { DESCRIPTION } from '../plan/document.js'
import { slugProblem, taskSlug } from '../plan/naming.js'
import { ask, HEADLESS } from '../policy/policy.js'
import { stepLines } from '../setup/lines.js'
import { trySetup } from '../setup/trial.js'
import { parse } from '../shared/args.js'
import { CliError, EXIT, usageError } from '../shared/errors.js'
import {
  branchExists,
  commitsBeyond,
  defaultBranch,
  git,
  gitWorktrees,
  hasOrigin,
  revision,
  uncommittedPaths,
} from '../shared/git.js'
import type { Io } from '../shared/io.js'
import { parseIssue } from '../shared/issue-number.js'
import { printJson } from '../shared/output.js'
import { requireRoot } from '../shared/root.js'
import { storeRoot } from '../state/location.js'
import { readReviews } from '../state/reviews.js'
import type { RunState } from '../state/run-state.js'
import { listRuns } from '../state/runs.js'
import { appendEvent } from '../state/store.js'
import { templateFor } from '../templates/choice.js'
import { openWorkFolder, shownPath, workFolder } from '../workspace/paths.js'
import { branchBlock, branchBody, outsideBlock, withBlock } from './block.js'
import { summaryLines } from './body.js'
import { pushBranch } from './push.js'
import { SUMMARY_TEMPLATE, summaryProblems } from './summary.js'

export const START = 'wl pr start <branch> [--issue <number>] [--as <slug>] [--json]'
const TITLE = /^# (\S.*)\n/
const descriptionPath = (root: string, slug: string) => join(workFolder(root, slug), DESCRIPTION)
const again = (branch: string) => `wl pr start ${branch}`

/** Where a branch leaves the default one, as the code host will compare them. */
function comparison(root: string, branch: string) {
  const name = defaultBranch(root)
  const target = [`refs/remotes/origin/${name}`, `refs/heads/${name}`].find((ref) =>
    revision(root, ref),
  )
  if (!target) return null
  return { base: git(root, ['merge-base', target, `refs/heads/${branch}`]), name }
}

function requireBranch(root: string, branch: string) {
  const main = defaultBranch(root)
  const other = 'name a branch with the commits to propose, such as wl pr start short-links.'
  if (branch === main)
    throw new CliError(
      `${branch} is the default branch, so there is nothing to compare it with.`,
      EXIT.refused,
      `git switch -c <branch> takes its commits to one of their own. Then, ${other}`,
    )
  if (branch.startsWith('-') || !branchExists(root, branch))
    throw new CliError(`There is no branch ${branch} here.`, EXIT.refused, other)
  const from = comparison(root, branch)
  const commits = from && commitsBeyond(root, branch, [from.base])
  if (!from || !commits?.length)
    throw new CliError(
      `${branch} has no commits over ${main}.`,
      EXIT.refused,
      `commit the change, then run ${again(branch)}.`,
    )
  return { ...from, commits: commits.reverse() }
}

function slugFor(
  root: string,
  runs: readonly RunState[],
  branch: string,
  given: string | undefined,
) {
  // Work that was dropped leaves its folder, and starting again goes on with what was written there.
  const taken = (slug: string) => {
    const last = runs.find((run) => run.slug === slug)
    return last?.outside?.branch?.name === branch
      ? last.phase !== 'dropped'
      : Boolean(last && last.phase !== 'dropped') || existsSync(workFolder(root, slug))
  }
  if (given === undefined) {
    const [type = '', ...rest] = branch.split('/')
    const name =
      rest.length && (WORK_TYPES as readonly string[]).includes(type) ? rest.join(' ') : branch
    return taskSlug(name, branch, taken)
  }
  const problem = slugProblem(given)
  if (problem) throw usageError(problem, START)
  if (taken(given))
    throw new CliError(`Work named ${given} already exists.`, EXIT.refused, 'choose another name.')
  return given
}

/** `wl pr start`. It opens nothing. When the checks pass, it leaves a description to complete. */
export async function startBranch(args: string[], io: Io): Promise<number> {
  const { values, positionals } = parse(
    args,
    { issue: { type: 'string' }, as: { type: 'string' }, json: { type: 'boolean' } },
    START,
    true,
  )
  const [branch] = positionals
  if (!branch || positionals.length !== 1) throw usageError('Name one branch.', START)
  const issue = values.issue === undefined ? undefined : parseIssue(values.issue)
  if (issue === null) throw usageError('--issue takes the number of an issue.', START)
  const root = requireRoot(io.cwd)
  const store = storeRoot(io.env)
  const runs = listRuns(store, { repo: root })
  const { base, name, commits } = requireBranch(root, branch)
  const open = runs.find(
    (run) => run.branch === branch && !run.merge && !['dropped', 'closed'].includes(run.phase),
  )
  if (open && !open.outside)
    throw new CliError(
      `${branch} is the branch of ${open.slug}, which was built with wl.`,
      EXIT.refused,
      `wl pr ${open.slug}`,
    )
  const slug = open?.slug ?? slugFor(root, runs, branch, values.as)
  // Git lets one worktree at most have the branch, and it may not be the one of this command.
  const checkout = gitWorktrees(root).find((tree) => tree.branch === branch)
  const uncommitted = checkout && existsSync(checkout.path) ? uncommittedPaths(checkout.path) : []

  const stop = new AbortController()
  const interrupted = () => stop.abort()
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, interrupted)
  let trial: Awaited<ReturnType<typeof trySetup>>
  try {
    trial = await trySetup(root, io, stop.signal, (line) => io.err(line), branch)
  } finally {
    for (const signal of ['SIGINT', 'SIGTERM'] as const) process.removeListener(signal, interrupted)
  }
  if (stop.signal.aborted)
    throw new CliError(
      'Interrupted. The worktree of the checks was removed.',
      EXIT.negative,
      again(branch),
    )
  const { commit } = trial
  const steps = [...(trial.setup ? [trial.setup] : []), ...trial.checks]
  const unable = steps.some(({ couldNotRun }) => couldNotRun !== undefined)
  const path = descriptionPath(root, slug)
  const next = trial.passed
    ? `complete ${open ? 'or read again ' : ''}its summary, show it to the person, then run wl pr ${slug}`
    : unable
      ? UNABLE_NEXT
      : `correct it, commit, and run ${again(branch)} again. Nothing was opened.`
  if (trial.passed) {
    const checks = trial.checks.map(({ name, passed, seconds }) => ({ name, passed, seconds }))
    if (open)
      appendEvent(store, open.id, root, {
        ...{ type: 'branch.checked', commit, base, checks },
        ...(issue ? { issue } : {}),
      })
    else
      startWork({ root, store, io }, slug, {
        ...{ type: 'branch.started', slug, branch, commit, base, checks },
        ...(issue ? { issue } : {}),
      })
    if (!existsSync(path)) {
      openWorkFolder(root, slug)
      mkdirSync(dirname(path), { recursive: true })
      // One commit says what the change is. With several, the first one is only a proposal.
      const subject = commits[0]?.replace(/^\S+ /, '')
      writeFileSync(path, `# ${subject}\n\n${SUMMARY_TEMPLATE}`)
    }
  }
  if (values.json)
    printJson(io, 'wholeloop/pr-start@1', {
      ...{ slug, branch, base, commit, commits: commits.length, uncommitted },
      ...{ passed: trial.passed, setup: trial.setup, checks: trial.checks },
      ...(trial.passed ? { description: path } : {}),
      next,
    })
  else
    io.out(
      [
        `Branch: ${branch}, ${commits.length} ${commits.length === 1 ? 'commit' : 'commits'} over ${name}, at ${commit.slice(0, 7)}.`,
        ...(uncommitted.length
          ? [`Not committed, so not checked and not proposed: ${uncommitted.join(', ')}.`]
          : []),
        ...(trial.setup && !trial.setup.passed ? stepLines('setup', trial.setup) : []),
        ...trial.checks.flatMap((check) => stepLines(check.name, check)),
        ...(trial.missing.length
          ? [
              `The failure names ${trial.missing.join(', ')}, which Git ignores and a new worktree does not have.`,
            ]
          : []),
        `Checks on that commit: ${trial.passed ? 'PASS' : 'FAIL'}.`,
        ...(trial.passed ? [NO_CRITERIA, `Description: ${shownPath(io.cwd, path)}`] : []),
        `Next: ${next}`,
      ].join('\n'),
    )
  return trial.passed ? EXIT.ok : EXIT.negative
}

function readDescription(root: string, slug: string) {
  const path = descriptionPath(root, slug)
  const text = existsSync(path) ? readFileSync(path, 'utf8').trimStart() : ''
  const title = TITLE.exec(text)?.[1]?.trim()
  const summary = text.replace(TITLE, '')
  const problems = [
    ...(title ? [] : ['its first line is not "# <title of the change>"']),
    ...(text ? summaryProblems(summary) : ['it is not there']),
  ]
  if (!title || problems.length)
    throw new CliError(
      `${path} cannot open a pull request yet:\n${problems.map((problem) => `- ${problem}`).join('\n')}`,
      EXIT.refused,
      `write it, show it to the person, then run wl pr ${slug}.`,
    )
  return { title, summary: summaryLines(summary).join('\n').trim() }
}

/** Opens the pull request of a checked branch, or brings the part of wl in it up to date. */
export function publishBranch(
  { root, store, run }: RunContext,
  io: Io,
  flags: { ready?: boolean; json?: boolean },
): number {
  const { branch, commit } = run
  const host = hostFor(root, io.env, run.pr?.url)
  if (io.env[HEADLESS]) ask(`Opening the ${host.change} of a branch is the person's step.`)
  if (!branch || !commit || !run.outside?.branch)
    throw new CliError(
      `${run.slug} follows a change that wl did not build, and it has no branch here.`,
      EXIT.refused,
      `wl learn ${run.slug}`,
    )
  if (run.merge || run.phase === 'closed')
    throw new CliError(
      `The ${host.change} of ${run.slug} is ${run.merge ? 'merged' : 'closed'}.`,
      EXIT.refused,
      run.merge ? `wl release ${run.slug}` : `${again(branch)} --as <another name>`,
    )
  const head = revision(root, `refs/heads/${branch}`)
  if (head !== commit)
    throw new CliError(
      head
        ? `${branch} is at ${head.slice(0, 7)}, and the checks ran on ${commit.slice(0, 7)}.`
        : `The branch ${branch} is no longer here.`,
      EXIT.refused,
      head ? `${again(branch)} runs them again.` : 'restore the branch, or drop the work.',
    )
  if (!hasOrigin(root))
    throw new CliError(
      'This repository has no origin remote to push to.',
      EXIT.refused,
      'ask the person to add an origin remote.',
    )
  host.requireAuth()
  const [existing] = host.listOpen(branch)
  const description = existing ? null : readDescription(root, run.slug)
  const from = comparison(root, branch)
  const review = readReviews(store, root)
    .filter((record) => record.head === commit && record.finished)
    .at(-1)
  const facts = {
    commit,
    commits: (from && commitsBeyond(root, branch, [from.base])?.reverse()) ?? [],
    checks: run.outside.branch.checks,
    ...(review ? { review: { findings: review.findings.length } } : {}),
  }
  const closes = run.issue ? `Closes #${run.issue}` : undefined
  const mentions = (text: string) =>
    run.issue !== null && new RegExp(`#${run.issue}\\b`).test(outsideBlock(text))
  pushBranch(root, branch)

  const folder = mkdtempSync(join(tmpdir(), 'wl-pr-'))
  const file = join(folder, 'body.md')
  const published = { commit, url: existing?.url ?? '', number: existing?.number ?? 0 }
  let updated = false
  try {
    if (existing) {
      const body = existing.body ?? ''
      const block = branchBlock({ ...facts, ...(closes && !mentions(body) ? { closes } : {}) })
      const text = withBlock(body, block)
      updated = text.trim() !== body.replaceAll('\r\n', '\n').trim()
      if (updated) {
        writeFileSync(file, text)
        host.editBody(existing.number, file)
      }
    } else if (description) {
      const template = templateFor(root, io.env, 'pull-request').text
      const summary = [closes, description.summary].filter(Boolean).join('\n\n')
      writeFileSync(file, branchBody(summary, template, branchBlock(facts)))
      const created = host.create({
        ...{ draft: true, base: defaultBranch(root), branch, title: description.title },
        bodyFile: file,
      })
      Object.assign(published, created)
    }
  } catch (error) {
    const detail = String((error as { stderr?: unknown }).stderr ?? '').trim()
    throw new CliError(
      `${branch} is pushed, but ${host.cli} could not ${existing ? 'update' : 'open'} its ${host.change}${detail ? `: ${detail}` : '.'}`,
      EXIT.refused,
      `wl pr ${run.slug}, once the cause is fixed.`,
    )
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
  const { url, number } = published
  if (!run.pr) appendEvent(store, run.id, root, { type: 'pr.opened', url, number })
  else if (run.pr.head !== commit)
    appendEvent(store, run.id, root, { type: 'pr.updated', url, number, commit })
  const marked = Boolean(flags.ready && (existing ? existing.isDraft : true))
  if (marked) {
    host.ready(number)
    appendEvent(store, run.id, root, { type: 'pr.ready', url, number })
  }
  const draft = marked ? false : existing ? (existing.isDraft ?? null) : true
  const next = draft
    ? `wl pr ${run.slug} --ready, when the person wants its review.`
    : `once the person merges it, wl release ${run.slug}.`
  const shared = { host: host.id, url, number, rehearse: null }
  if (flags.json)
    printJson(
      io,
      'wholeloop/pr@1',
      existing
        ? { ...shared, draft, existing: true, updated }
        : { ...shared, draft: draft === true, existing: false },
    )
  else
    io.out(
      [
        !existing
          ? `Opened ${draft ? 'a draft' : 'a'} ${host.change}: ${url}`
          : marked
            ? `Marked the ${host.change} ready for review: ${url}`
            : updated
              ? `Updated the part of wl in the ${host.change}: ${url}`
              : `The ${host.change} is up to date: ${url}`,
        `Next: ${next}`,
      ].join('\n'),
    )
  return EXIT.ok
}
