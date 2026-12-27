// What Git says about the page of a change, in any clone and without the records of wl (#686). A file has
// the same id wherever its content is the same, so the ids of the page can be looked for.
import { contains, defaultBranch, git, revision, treeOf } from '../../shared/git.js'
import type { Proof, ProofFile } from './report.js'

export interface Located {
  files: 'same' | 'different' | 'not checked' | 'not here'
  merged: {
    state: 'same files' | 'same change' | 'different' | 'not there'
    branch: string
    commit?: string
    between?: { count: number; commits: string[] }
    paths?: string[]
  }
}
/** Enough to find a merge, and little enough for a repository with a long life. */
const LOOKED = 2000
const NAMED = 5

const lines = (text: string) => text.split('\n').filter(Boolean)

/** The id of each file of a commit, by its path. */
function idsAt(root: string, commit: string): Map<string, string> {
  const found = new Map<string, string>()
  for (const entry of git(root, ['ls-tree', '-r', '-z', '--full-tree', commit]).split('\0')) {
    const [, id, path] = /^\d+ \w+ ([\da-f]+)\t([\s\S]*)$/.exec(entry) ?? []
    if (id && path) found.set(path, id)
  }
  return found
}

/** A part of its path was taken out of the page, so only what is in the file can be looked for. */
const cleaned = ({ path }: ProofFile) => path.includes('[')

function changedAt(root: string, commit: string, files: readonly ProofFile[]): string[] {
  const ids = idsAt(root, commit)
  const all = new Set(ids.values())
  return files
    .filter((file) =>
      ids.has(file.path) || !cleaned(file)
        ? (ids.get(file.path) ?? null) !== file.after
        : file.after !== null && !all.has(file.after),
    )
    .map(({ path }) => path)
}

/** The first commit of the branch, without the ones of what it merged, that brought another in. */
function broughtBy(root: string, commit: string, tip: string): string {
  const since = lines(
    git(root, ['rev-list', '--first-parent', '--ancestry-path', `${commit}..${tip}`]),
  )
  const own = lines(git(root, ['rev-list', '--first-parent', `--max-count=${LOOKED}`, tip]))
  // It is one of the commits of the branch itself.
  if (own.includes(commit)) return commit
  return since.at(-1) ?? commit
}

/** What the branch had when the change came in, and the change did not. */
function betweenOf(root: string, before: string, commit: string): Located['merged']['between'] {
  try {
    const found = lines(git(root, ['log', '--no-merges', '--format=%h %s', `${commit}..${before}`]))
    return found.length ? { count: found.length, commits: found.slice(0, NAMED) } : undefined
  } catch {
    // The first commit of a history has nothing before it.
    return undefined
  }
}

interface Candidate {
  commit: string
  tree: string
  subject: string
}

/**
 * The commit of the branch that says it is this change: the one that the page names, one with the number
 * of its request, or the one that kept its subject. It is how a merge with something else is found, which
 * no id of a file can tell.
 */
function named(proof: Proof, subject: string | null, candidates: readonly Candidate[]) {
  const { merged, request } = proof
  const number = request && new RegExp(`(?:#|!)${request.number}\\b`)
  return (
    candidates.find(({ commit }) => commit === merged) ??
    candidates.find((candidate) => number?.test(candidate.subject)) ??
    candidates.find((candidate) => candidate.subject === subject)
  )
}

function inBranch(
  root: string,
  proof: Proof,
  here: boolean,
  ref: string,
  branch: string,
): Located['merged'] {
  const { commit, tree, files } = proof
  const compare = (at: string, before: string | null): Located['merged'] => {
    const place = { branch, commit: at }
    if (treeOf(root, at) === tree) return { state: 'same files', ...place }
    const paths = changedAt(root, at, files)
    if (paths.length) return { state: 'different', ...place, paths }
    const between = before && here ? betweenOf(root, before, commit) : undefined
    return { state: 'same change', ...place, ...(between ? { between } : {}) }
  }
  if (here && contains(root, commit, ref)) {
    const at = broughtBy(root, commit, ref)
    return compare(at, `${at}^1`)
  }
  let since = ''
  try {
    since = here ? `${git(root, ['merge-base', commit, ref])}..` : ''
  } catch {
    // Two histories without a common commit are looked at from the end.
  }
  const candidates = lines(
    git(root, [
      ...['log', '--first-parent', `--max-count=${LOOKED}`, '--format=%H %T %s'],
      `${since}${ref}`,
    ]),
  )
    .reverse()
    .map((line): Candidate => {
      const [at = '', its = '', ...subject] = line.split(' ')
      return { commit: at, tree: its, subject: subject.join(' ') }
    })
  const exact = candidates.find((candidate) => candidate.tree === tree)
  if (exact) return { state: 'same files', branch, commit: exact.commit }
  // Without files there is nothing that could be recognized.
  if (!files.length) return { state: 'not there', branch }
  // Only a commit that touches one of them can be the one that brought them.
  const paths = files.filter((file) => !cleaned(file)).map(({ path }) => path)
  const touching = new Set(
    lines(
      git(root, [
        ...['--literal-pathspecs', 'log', '--first-parent', `--max-count=${LOOKED}`],
        ...['--format=%H', `${since}${ref}`, '--', ...paths],
      ]),
    ),
  )
  const found = candidates.find(
    ({ commit: at }) => touching.has(at) && !changedAt(root, at, files).length,
  )
  if (found) return compare(found.commit, `${found.commit}^1`)
  const subject = here ? git(root, ['log', '-1', '--format=%s', commit]) : null
  const other = named(proof, subject, candidates)
  return other ? compare(other.commit, `${other.commit}^1`) : { state: 'not there', branch }
}

/**
 * Whether the commit and the files of a page are here and the same, and whether they were merged.
 * It reads Git and brings nothing from the network.
 */
export function locate(root: string, proof: Proof): Located {
  const { commit, tree, checked, files } = proof
  // Git takes any whole id as known, unless it has to be a commit.
  const here = /^[\da-f]{40,64}$/.test(commit) && revision(root, `${commit}^{commit}`) !== null
  const stated = () => {
    if (!here) return 'not here' as const
    if (tree && treeOf(root, commit) !== tree) return 'different' as const
    // A page can name the right commit and other files.
    if (changedAt(root, commit, files).length) return 'different' as const
    return checked && tree ? ('same' as const) : ('not checked' as const)
  }
  const branch = defaultBranch(root)
  // What origin has is what everybody has. The branch of here can have more, before it is pushed.
  const refs = [`refs/remotes/origin/${branch}`, `refs/heads/${branch}`].filter((ref) =>
    revision(root, ref),
  )
  let merged: Located['merged'] = { state: 'not there', branch }
  for (const ref of refs) {
    merged = inBranch(root, proof, here, ref, branch)
    if (merged.state !== 'not there') break
  }
  return { files: stated(), merged }
}
