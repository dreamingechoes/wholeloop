// Advance only the named integration branch and only to a reviewed, checked commit.

import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadRun } from '../build/context.js'
import type { Io } from '../cli/io.js'
import { trackerReference } from '../plan/issue.js'
import { authorize, checkedDiff, proof, reviewedTree } from '../policy/decision.js'
import { activePolicy, ask, type Policy } from '../policy/policy.js'
import { readPrStatus } from '../pr/status.js'
import { gh } from '../shared/gh.js'
import { fetchBranch, git, gitWorktrees, validBranchName } from '../shared/git.js'
import { listRuns } from '../state/runs.js'
import { appendEvent } from '../state/store.js'

const branchRef = (name: string) => `refs/heads/${name}`
const originRef = (name: string) => `refs/remotes/origin/${name}`

function ref(root: string, name: string) {
  try {
    return git(root, ['rev-parse', '--verify', name])
  } catch {
    return null
  }
}

function contains(root: string, base: string, tip: string) {
  try {
    git(root, ['merge-base', '--is-ancestor', base, tip])
    return true
  } catch {
    return false
  }
}

function remoteDefault(root: string, env: NodeJS.ProcessEnv) {
  const declaration = execFileSync('git', ['ls-remote', '--symref', 'origin', 'HEAD'], {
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

function publish(
  root: string,
  io: Io,
  grant: Policy,
  branch: string,
  commit: string,
  local: string | null,
) {
  const { branch: checked } = target(root, grant, io.env)
  if (checked !== branch) return ask('The integration branch changed.')
  execFileSync('git', ['push', '--quiet', 'origin', `${commit}:${branchRef(branch)}`], {
    cwd: root,
    env: { ...io.env, GIT_TERMINAL_PROMPT: '0' },
    timeout: 20_000,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  git(root, ['update-ref', branchRef(branch), commit, local ?? '0'.repeat(commit.length)])
}

export function prepareIntegration(root: string, store: string, io: Io, grant: Policy) {
  const { branch, main } = target(root, grant, io.env)
  if (!grant.points.includes('integrate')) return ask('The policy does not cover integrate.')
  if (!fetchBranch(root, main).ok) return ask(`Cannot verify origin/${main} for integration.`)
  const defaultHead = ref(root, originRef(main)) ?? ask(`Cannot read origin/${main}.`)
  const fetched = fetchBranch(root, branch)
  if (!fetched.ok && !fetched.missing) return ask(`Cannot verify origin/${branch} for integration.`)
  const remote = fetched.ok ? ref(root, originRef(branch)) : null
  const local = ref(root, branchRef(branch))
  if (local && remote && !contains(root, local, remote))
    return ask(`Inspect the local integration branch ${branch} before publishing it.`)
  if (local && !remote && local !== defaultHead)
    return ask(`The local branch ${branch} already contains work. Inspect it before publishing it.`)
  if (remote && !contains(root, remote, defaultHead) && !contains(root, defaultHead, remote))
    return ask(`Reconcile ${branch} and ${main} before the factory can integrate more work.`)
  const commit = remote && contains(root, defaultHead, remote) ? remote : defaultHead
  if (activePolicy(store, root).id !== grant.id)
    return ask('The policy changed before integration.')
  if (commit !== remote) publish(root, io, grant, branch, commit, local)
  else if (commit !== local)
    git(root, ['update-ref', branchRef(branch), commit, local ?? '0'.repeat(commit.length)])
  return { branch, main, commit }
}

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
  const pull = JSON.parse(
    gh(
      root,
      io.env,
      ['pr', 'view', run.pr.url, '--json', 'state,isDraft,baseRefName,headRefOid'],
      20_000,
    ),
  ) as {
    state?: string
    isDraft?: boolean
    baseRefName?: string
    headRefOid?: string
  }
  const head = ref(root, branchRef(run.branch))
  if (
    !head ||
    pull.isDraft !== false ||
    pull.baseRefName !== base.branch ||
    pull.headRefOid !== head ||
    !['OPEN', 'MERGED'].includes(pull.state ?? '') ||
    ref(root, `${head}^{tree}`) !== run.committedTree
  )
    return ask('The current pull request and its base must match the reviewed result.')
  const status = readPrStatus(context, io)
  if (
    status.head !== head ||
    status.comments.length ||
    status.checks.some((check) => check.required && !['pass', 'skipping'].includes(check.bucket))
  )
    return ask('The current required CI or review feedback needs attention before integration.')
  const evidence = reviewedTree(run, run.committedTree)
  checkedDiff(context, io, grant, run.committedTree)
  if (activePolicy(store, root).id !== grant.id)
    return ask('The policy changed before integration.')
  if (!contains(root, head, base.commit)) {
    if (!contains(root, base.commit, head))
      return ask(`Update and recheck ${run.slug} against ${base.branch}.`)
    publish(root, io, grant, base.branch, head, base.commit)
  }
  appendEvent(store, run.id, root, {
    type: 'policy.integrated',
    branch: base.branch,
    commit: head,
    policy: proof(grant, 'integrate', `${evidence} Integrated ${head} into ${base.branch}.`),
  })
}

export function integrationPullRequest(root: string, store: string, io: Io, policy: Policy) {
  const { branch, main } = target(root, policy, io.env)
  const items = listRuns(store, { repo: root }).filter(
    ({ integrated }) => integrated?.branch === branch,
  )
  if (!items.length) return undefined
  const existing = JSON.parse(
    gh(
      root,
      io.env,
      ['pr', 'list', '--head', branch, '--base', main, '--state', 'open', '--json', 'url,number'],
      20_000,
    ),
  ) as { url: string; number: number }[]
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
    if (activePolicy(store, root).id !== policy.id)
      return ask('The policy changed before publication.')
    const open = existing[0]
    if (open) {
      gh(root, io.env, ['pr', 'edit', String(open.number), '--body-file', file], 20_000)
      return open.url
    }
    return gh(
      root,
      io.env,
      [
        'pr',
        'create',
        '--draft',
        '--head',
        branch,
        '--base',
        main,
        '--title',
        'chore: review integrated work',
        '--body-file',
        file,
      ],
      20_000,
    )
      .split('\n')
      .at(-1)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}
