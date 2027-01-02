// Advance only the named integration branch and only to a reviewed, checked commit.

import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadRun } from '../build/context.js'
import { hostFor } from '../hosts/index.js'
import { trackerReference } from '../plan/issue.js'
import { authorize, checkedDiff, proof, reviewedTree } from '../policy/decision.js'
import { ask, type Policy } from '../policy/policy.js'
import { readPrStatus } from '../pr/status.js'
import {
  contains,
  fetchBranch,
  git,
  gitWorktrees,
  kept,
  revision,
  validBranchName,
} from '../shared/git.js'
import type { Io } from '../shared/io.js'
import { program } from '../shared/program.js'
import { isSound, readableRuns } from '../state/runs.js'
import { appendEvent } from '../state/store.js'
import { type Looks, lastLook } from './last-look.js'

const branchRef = (name: string) => `refs/heads/${name}`
const originRef = (name: string) => `refs/remotes/origin/${name}`

function remoteDefault(root: string, env: NodeJS.ProcessEnv) {
  const declaration = execFileSync(program('git'), ['ls-remote', '--symref', 'origin', 'HEAD'], {
    cwd: root,
    env: { ...env, GIT_TERMINAL_PROMPT: '0' },
    timeout: 20_000,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  return (
    /^ref: refs\/heads\/(.+)\tHEAD$/m.exec(declaration)?.[1] ??
    ask('The default branch on origin could not be verified.')
  )
}

function target(root: string, grant: Policy, env: NodeJS.ProcessEnv) {
  const branch = grant.integration
  const main = remoteDefault(root, env)
  if (grant.until !== 'integrated' || !branch || !validBranchName(root, branch) || branch === main)
    return ask('The integration branch must be distinct from the current default branch.')
  if (gitWorktrees(root).some((entry) => entry.branch === branch))
    return ask(`Switch the worktree using ${branch} to another branch before integration.`)
  return { branch, main }
}

function requireLook(at: Looks, grant: Policy, before: 'integration' | 'publication') {
  const refused = lastLook(at, grant, 'integration')
  if (refused) ask(`${refused} before ${before}.`)
}

function publish(
  root: string,
  store: string,
  io: Io,
  grant: Policy,
  branch: string,
  commit: string,
  local: string | null,
) {
  const { branch: checked } = target(root, grant, io.env)
  if (checked !== branch) return ask('The integration branch changed.')
  requireLook({ root, store }, grant, 'integration')
  execFileSync(
    program('git'),
    kept('push', '--quiet', 'origin', `${commit}:${branchRef(branch)}`),
    {
      cwd: root,
      env: { ...io.env, GIT_TERMINAL_PROMPT: '0' },
      timeout: 20_000,
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  )
  git(root, ['update-ref', branchRef(branch), commit, local ?? '0'.repeat(commit.length)])
}

/**
 * The integration branch and its commit, after bringing what the default branch has. It publishes
 * the branch when it is needed. Refuses when either side has work that the other does not know,
 * because joining them is for a person.
 */
export function prepareIntegration(root: string, store: string, io: Io, grant: Policy) {
  if (!hostFor(root, io.env).integration) return ask('Factory integration needs GitHub for now.')
  const { branch, main } = target(root, grant, io.env)
  if (!grant.points.includes('integrate')) return ask('The policy does not cover integrate.')
  if (!fetchBranch(root, main).ok) return ask(`Cannot verify origin/${main} for integration.`)
  const defaultHead = revision(root, originRef(main)) ?? ask(`Cannot read origin/${main}.`)
  const fetched = fetchBranch(root, branch)
  if (!fetched.ok && !fetched.missing) return ask(`Cannot verify origin/${branch} for integration.`)
  const remote = fetched.ok ? revision(root, originRef(branch)) : null
  const local = revision(root, branchRef(branch))
  if (local && remote && !contains(root, local, remote))
    return ask(`Inspect the local integration branch ${branch} before publishing it.`)
  if (local && !remote && local !== defaultHead)
    return ask(`The local branch ${branch} already contains work. Inspect it before publishing it.`)
  if (remote && !contains(root, remote, defaultHead) && !contains(root, defaultHead, remote))
    return ask(`Reconcile ${branch} and ${main} before the factory can integrate more work.`)
  const commit = remote && contains(root, defaultHead, remote) ? remote : defaultHead
  requireLook({ root, store }, grant, 'integration')
  if (commit !== remote) publish(root, store, io, grant, branch, commit, local)
  else if (commit !== local)
    git(root, ['update-ref', branchRef(branch), commit, local ?? '0'.repeat(commit.length)])
  return { branch, main, commit }
}

/**
 * Advance the integration branch to this change. The pull request, its checks, its comments and its
 * review are read again first, and anything that does not match refuses.
 */
export function integrateRun(io: Io, slug: string, expected: Policy) {
  const context = loadRun(io, slug, 'wl factory')
  const { root, store, run } = context
  const grant = authorize(context, io, 'integrate')
  if (
    grant.id !== expected.id ||
    run.integrationBase !== grant.integration ||
    !run.ready ||
    !run.pr ||
    !run.committedTree ||
    !run.branch
  )
    return ask('The run needs a ready pull request to the policy’s integration branch.')
  const base = prepareIntegration(root, store, io, grant)
  const pull = hostFor(root, io.env).view(
    run.pr.url,
    ['state', 'isDraft', 'baseRefName', 'headRefOid'],
    20_000,
  )
  const head = revision(root, branchRef(run.branch))
  if (
    !head ||
    pull.isDraft !== false ||
    pull.baseRefName !== base.branch ||
    pull.headRefOid !== head ||
    !['OPEN', 'MERGED'].includes(pull.state ?? '') ||
    revision(root, `${head}^{tree}`) !== run.committedTree
  )
    return ask('The current pull request and its base must match the reviewed result.')
  const status = readPrStatus(context, io)
  if (
    status.head !== head ||
    status.comments.length ||
    status.checks.some((check) => check.required && !['pass', 'skipping'].includes(check.bucket))
  )
    return ask('The current required CI or review feedback needs attention before integration.')
  const review = reviewedTree(context, run.committedTree, grant, io.env)
  checkedDiff(context, io, grant, run.committedTree)
  requireLook({ root, store }, grant, 'integration')
  if (!contains(root, head, base.commit)) {
    if (!contains(root, base.commit, head))
      return ask(`Update and recheck ${run.slug} against ${base.branch}.`)
    publish(root, store, io, grant, base.branch, head, base.commit)
  }
  appendEvent(store, run.id, root, {
    type: 'policy.integrated',
    branch: base.branch,
    commit: head,
    policy: proof(grant, 'integrate', {
      ...review,
      evidence: `${review.evidence} Integrated ${head} into ${base.branch}.`,
    }),
  })
}

/**
 * The address of the draft that collects the integrated work, made or brought up to date. Undefined
 * when nothing was integrated.
 */
export function integrationPullRequest(root: string, store: string, io: Io, policy: Policy) {
  if (!hostFor(root, io.env).integration) return ask('Factory integration needs GitHub for now.')
  const { branch, main } = target(root, policy, io.env)
  const items = readableRuns(store, root)
    .filter(isSound)
    .filter(({ integrated }) => integrated?.branch === branch)
  if (!items.length) return undefined
  const host = hostFor(root, io.env)
  const existing = host.listOpen(branch, main)
  if (existing.length > 1)
    return ask(`Leave one pull request from ${branch} to ${main} before continuing.`)
  const directory = mkdtempSync(join(tmpdir(), 'wl-integration-'))
  try {
    const file = join(directory, 'body.md')
    writeFileSync(
      file,
      [
        '## Why',
        '',
        'Review the work collected on the integration branch.',
        '',
        '## What changes',
        '',
        ...items.map(
          ({ tracker, slug, pr }) =>
            `- ${tracker?.title.replace(/[\r\n]/g, ' ') ?? slug}${pr ? ` (${pr.url})` : ''}.`,
        ),
        '',
        '## Verification',
        '',
        'Each item has recorded passing checks and a review of its checked tree.',
        '',
        ...new Set(items.flatMap(({ tracker }) => trackerReference(root, io.env, tracker) ?? [])),
      ].join('\n'),
    )
    requireLook({ root, store }, policy, 'publication')
    const open = existing[0]
    if (open) {
      host.editBody(open.number, file, 20_000)
      return open.url
    }
    return host.create({
      branch,
      base: main,
      title: 'chore: review integrated work',
      bodyFile: file,
      draft: true,
      integration: true,
    }).url
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}
