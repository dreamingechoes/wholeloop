// A review compares pinned Git objects and never switches the person's checkout.

import { execFileSync } from 'node:child_process'
import { hostFor } from '../hosts/index.js'
import { commitId, type HostPull } from '../hosts/types.js'
import { readIssue, trackerIssueNumber } from '../plan/issue.js'
import { CliError, EXIT } from '../shared/errors.js'
import { defaultBranch, fetchBranch, git } from '../shared/git.js'
import { program } from '../shared/program.js'
import { findRun } from '../state/runs.js'

function refuse(message: string): never {
  throw new CliError(
    message,
    EXIT.refused,
    'review from a checkout of the pull request’s repository.',
  )
}
function resolve(root: string, ref: string): string | null {
  try {
    return git(root, ['rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`])
  } catch {
    return null
  }
}
function requireCommit(root: string, hash: string, fetch: string) {
  if (resolve(root, hash) === hash) return hash
  const result = fetchBranch(root, fetch)
  if (!result.ok || resolve(root, hash) !== hash)
    refuse(`Could not fetch the pinned commit ${hash}.`)
  return hash
}

/**
 * The two commits to compare. A pull request wins over a branch of the same name. Refuses one of
 * another repository.
 */
export function reviewTarget(root: string, env: NodeJS.ProcessEnv, target: string) {
  const isPull = /^\d+$/.test(target) || /^https?:\/\//i.test(target)
  if (target.startsWith('-')) refuse('Name a pull request or branch.')
  const host = hostFor(root, env)
  let pull: HostPull | undefined
  try {
    pull = host.reviewPull(target)
  } catch (error) {
    if (isPull) throw error
  }
  if (pull) {
    if (!host.ownsPull(pull)) refuse('The pull request belongs to a different repository.')
    const head = requireCommit(root, pull.headRefOid, host.pullRef(pull.number))
    if (!commitId(pull.baseRefOid)) refuse('The code host did not report the base commit.')
    const base = requireCommit(
      root,
      pull.baseRefOid,
      `refs/heads/${pull.baseRefName ?? defaultBranch(root)}`,
    )
    return {
      target: pull.url,
      url: pull.url,
      head,
      base: git(root, ['merge-base', base, head]),
      pull,
    }
  }
  const head =
    resolve(root, `refs/heads/${target}`) ?? resolve(root, `refs/remotes/origin/${target}`)
  if (!head) refuse(`No branch named ${target} here.`)
  const base =
    resolve(root, `refs/remotes/origin/${defaultBranch(root)}`) ??
    resolve(root, `refs/heads/${defaultBranch(root)}`)
  if (!base) refuse('The repository has no default branch to compare.')
  return {
    target: `branch:${target}`,
    url: null,
    head,
    base: git(root, ['merge-base', base, head]),
    pull: undefined,
  }
}

/**
 * The description of a pull request with the tasks that it links. A link that cannot be read is
 * named, and one of another repository is not opened.
 */
export function pullIntent(root: string, env: NodeJS.ProcessEnv, pull: HostPull) {
  const body = pull.body ?? ''
  const linked = [
    ...(pull.closingIssuesReferences ?? []),
    ...[...body.matchAll(/https?:\/\/[^\s)<>]+\/issues\/([1-9]\d*)\b/gi)].map((match) => ({
      number: Number(match[1]),
      url: match[0],
    })),
  ]
  const numbers = new Set<number>()
  const unread = new Set<string>()
  for (const reference of linked) {
    if (
      Number.isSafeInteger(reference.number) &&
      reference.url &&
      trackerIssueNumber(root, env, {
        id: String(reference.number),
        title: '',
        body: '',
        url: reference.url,
      }) === reference.number
    )
      numbers.add(reference.number as number)
    else if (reference.url) unread.add(reference.url)
  }
  // The host may list closing issues separately, while a body can also cite a linked item by ID.
  for (const match of body.matchAll(/(?:^|\n)(?:Closes|Fixes|Resolves|Refs) #([1-9]\d*)\b/gi)) {
    const number = Number(match[1])
    if (Number.isSafeInteger(number)) numbers.add(number)
  }
  for (const match of body.matchAll(/(?:^|\n)Refs (https?:\/\/[^\s)<>]+)/gi)) {
    const url = match[1]
    if (url && !linked.some((reference) => reference.url === url)) unread.add(url)
  }
  const items = [...numbers].map((number) => ({ number, result: readIssue(root, env, number) }))
  const read = items.filter(({ result }) => 'text' in result)
  const summary = read.length
    ? 'Pull request description and linked tracker item(s) as intent.'
    : 'Pull request description as intent.'
  return {
    intent:
      summary +
      (items.length !== read.length || unread.size
        ? ' Some linked tracker items could not be read.'
        : ''),
    text: [
      `# ${pull.title || 'Pull request'}`,
      '',
      pull.body || '(No description.)',
      '',
      ...items.map(({ number, result }) =>
        'text' in result
          ? result.text
          : `Linked issue #${number} could not be read: ${result.problem}.`,
      ),
      ...[...unread].map(
        (url) => `Linked item ${url} could not be read from the configured repository.`,
      ),
    ].join('\n'),
  }
}

// Diff text and line numbers must keep whitespace that the general git helper trims.
function gitText(root: string, args: string[]) {
  return execFileSync(program('git'), args, {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 16 * 1024 * 1024,
  })
}

/** The change between two commits. It runs no program that the settings of Git could name. */
export function reviewDiff(root: string, base: string, head: string) {
  return gitText(root, ['diff', '--no-ext-diff', '--no-textconv', base, head])
}

/**
 * Whether a line belongs to what changed: a changed line of the file as it is now, or one of the
 * three next to it that the diff shows. A line of a deleted file counts as well.
 */
export function lineInHunks(root: string, base: string, head: string, file: string, line: number) {
  const diff = gitText(root, [
    'diff',
    ...['--no-ext-diff', '--no-textconv', '--no-color', '--no-renames', '--unified=3'],
    ...[base, head, '--', file],
  ])
  return inHunks(diff, line)
}

/** Whether a line belongs to what changed, in the text of a diff of one file. */
export function inHunks(diff: string, line: number) {
  const deleted = /^\+\+\+ \/dev\/null$/m.test(diff)
  return [...diff.matchAll(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/gm)].some((hunk) => {
    const [from, count] = deleted ? [hunk[1], hunk[2]] : [hunk[3], hunk[4]]
    return line >= Number(from) && line < Number(from) + Number(count ?? 1)
  })
}
/** Whether the file has the line, in the reviewed commit or in the one before it. */
export function lineInChange(root: string, base: string, head: string, file: string, line: number) {
  return [head, base].some((commit) => {
    try {
      const text = gitText(root, ['show', `${commit}:${file}`])
      return (
        text.length > 0 &&
        !text.includes('\0') &&
        line <= text.split('\n').length - Number(text.endsWith('\n'))
      )
    } catch {
      return false
    }
  })
}

/** What a person means when they name a branch by the name of its work. */
export function branchTarget(store: string, root: string, name: string): string {
  const run = findRun(store, root, name)
  if (!run?.outside || run.phase === 'dropped') return name
  return run.pr?.url ?? run.branch ?? name
}
