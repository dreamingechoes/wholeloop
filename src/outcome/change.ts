// Finds a change that is already in production (#591). A merge is read from the code host or from the
// default branch, because one that somebody only declares would date every reading wrongly.

import type { OutsideChange } from '../contracts/outcome.js'
import { hostFor } from '../hosts/index.js'
import { readMerge } from '../hosts/merge.js'
import { CliError, EXIT } from '../shared/errors.js'
import { defaultBranch, fetchBranch, git, revision } from '../shared/git.js'
import { webUrl } from '../shared/web-url.js'

export interface MergedChange extends OutsideChange {
  number?: number
  body: string
}

const PULL = /^[#!]?(\d{1,6})$/

/** Whether a text names a pull request and not a commit. */
export const namesPull = (target: string) => PULL.test(target) || webUrl(target) !== null

const refuse = (message: string, next: string) => new CliError(message, EXIT.refused, next)

function mergedPull(root: string, env: NodeJS.ProcessEnv, target: string): MergedChange {
  const host = hostFor(root, env)
  host.requireAuth()
  const pull = host.reviewPull(PULL.exec(target)?.[1] ?? target)
  if (!host.ownsPull(pull))
    throw refuse(
      `${pull.url} belongs to another repository.`,
      'run wl in the repository of the change.',
    )
  const view = readMerge(host, pull, 'run this again once the cause is fixed.')
  if (view.state !== 'MERGED')
    throw refuse(
      view.state === 'CLOSED'
        ? `${view.url} was closed without being merged.`
        : `${view.url} is still open.`,
      view.state === 'CLOSED'
        ? `name the ${host.change} or the commit that reached production.`
        : 'ask the person to merge it, then run this again.',
    )
  if (!view.mergeCommit || !view.mergedAt)
    throw refuse(
      `${view.url} is merged, but the host did not report a verifiable merge commit and time.`,
      'name the merge commit instead.',
    )
  return {
    ...{ commit: view.mergeCommit.oid, at: view.mergedAt, title: view.title, url: view.url },
    ...{ number: pull.number, body: view.body ?? '' },
  }
}

function mergedCommit(root: string, target: string): MergedChange {
  const base = defaultBranch(root)
  // The change can be newer than the last fetch. Without a network, what is here is what counts.
  fetchBranch(root, base)
  const commit = /^[0-9a-f]{4,64}$/i.test(target) ? revision(root, `${target}^{commit}`) : null
  if (!commit)
    throw refuse(
      `There is no commit ${target} here.`,
      'name a merged change request by its number or address, or a commit of the default branch.',
    )
  const within = [`refs/remotes/origin/${base}`, `refs/heads/${base}`].some((branch) => {
    try {
      git(root, ['merge-base', '--is-ancestor', commit, branch])
      return true
    } catch {
      return false
    }
  })
  if (!within)
    throw refuse(
      `${commit.slice(0, 7)} is not in ${base}, so it has not been merged.`,
      `name the commit that reached ${base}.`,
    )
  const [at = '', title = '', ...body] = git(root, [
    ...['show', '-s', '--format=%cI%n%s%n%b', commit],
  ]).split('\n')
  return { commit, at: new Date(at).toISOString(), title, body: body.join('\n').trim() }
}

/** The merge of that change. Refuses one that is not in the default branch. */
export const mergedChange = (root: string, env: NodeJS.ProcessEnv, target: string): MergedChange =>
  namesPull(target) ? mergedPull(root, env, target) : mergedCommit(root, target)
