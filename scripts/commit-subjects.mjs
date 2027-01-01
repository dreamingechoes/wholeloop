// The local push and CI use the same subject rule. Event text and ref ranges are data, never shell.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const SUBJECT =
  /^(feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert)(\([\w./-]+\))?!?: [a-z]\S*(?: \S+)*$/
const zero = (sha) => /^0+$/.test(sha)

const git = (...args) =>
  execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trimEnd()
const lines = (text) => (text ? text.split('\n') : [])
const sha = (value) => typeof value === 'string' && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i.test(value)
let range = 'the event range'

function subjects(...revisions) {
  range = revisions.join(' ')
  return lines(git('log', '--format=%s', ...revisions, '--'))
}

function commitExists(revision) {
  try {
    git('cat-file', '-e', `${revision}^{commit}`)
    return true
  } catch {
    return false
  }
}

// On a push to the default branch itself the fetched default ref already points to after.
// The event's introduced commits identify the old boundary when before is unreachable.
function eventBoundary(event) {
  const introduced = new Set(event.commits?.map(({ id }) => id) ?? [])
  if (!introduced.size || [...introduced].some((id) => !sha(id)))
    throw new Error('Missing introduced commits')
  const parents = new Set(
    [...introduced].flatMap((id) =>
      git('show', '-s', '--format=%P', id).split(' ').filter(Boolean),
    ),
  )
  const boundary = [...parents].filter((id) => !introduced.has(id))
  const revisions = [event.after, ...(boundary.length ? ['--not', ...boundary] : [])]
  const actual = lines(git('rev-list', ...revisions, '--'))
  // Refuse an incomplete payload, rather than passing subjects we could not account for.
  if (actual.length !== introduced.size || actual.some((id) => !introduced.has(id)))
    throw new Error('Incomplete introduced commits')
  return revisions
}

function forcedRevisions(event) {
  const branch = event.repository?.default_branch ?? 'main'
  const refs = [`refs/remotes/origin/${branch}`, `refs/heads/${branch}`]
  const base = refs.find((ref) => commitExists(ref))
  if (base && git('rev-parse', base) !== event.after)
    return [`${git('merge-base', base, event.after)}..${event.after}`]
  if (commitExists(event.before))
    return [`${git('merge-base', event.before, event.after)}..${event.after}`]
  return eventBoundary(event)
}

function eventSubjects(path) {
  const event = JSON.parse(readFileSync(path, 'utf8'))
  if (event.pull_request) {
    const { title, base, head } = event.pull_request
    if (!sha(base.sha) || !sha(head.sha)) throw new Error('Invalid event revision')
    return [title, ...subjects('--no-merges', `${base.sha}..${head.sha}`)]
  }
  if (!event.after || !event.before || zero(event.after)) return []
  if (!sha(event.before) || !sha(event.after)) throw new Error('Invalid event revision')
  range = `${event.before}..${event.after}`
  if (zero(event.before)) return subjects(event.after)
  if (!event.forced && commitExists(event.before)) return subjects(range)
  const revisions = forcedRevisions(event)
  const checked = subjects(...revisions)
  console.log(`Checked commit subjects in ${revisions.join(' ')}.`)
  return checked
}

function pushSubjects(remote) {
  return readFileSync(0, 'utf8')
    .trim()
    .split('\n')
    .filter(Boolean)
    .flatMap((line) => {
      const [, local, remoteRef, previous] = line.split(' ')
      if (!local || !previous || zero(local) || !remoteRef?.startsWith('refs/heads/')) return []
      // Git writes the title of a merge, and a branch becomes one commit in main, so it never gets there.
      const merges = remoteRef === 'refs/heads/main' ? [] : ['--no-merges']
      // Only outgoing commits. The remote already has the rest, as what a branch takes when main moves, and
      // nobody can correct a subject there.
      return subjects(
        ...merges,
        ...(zero(previous) ? [local] : [`${previous}..${local}`]),
        ...['--not', `--remotes=${remote}`],
      )
    })
}

const [mode, value, ...extra] = process.argv.slice(2)
let checked
try {
  checked =
    mode === '--event' && value
      ? eventSubjects(value)
      : mode === '--push' && value
        ? pushSubjects(value)
        : mode === '--subjects'
          ? [value, ...extra]
          : null
} catch {
  console.error(
    `Could not read commit range ${range}. Run git fetch --all and inspect the range with git log.`,
  )
  process.exit(4)
}

if (!checked) {
  console.error('Use --event <path>, --push <remote> or --subjects <subject>...')
  process.exitCode = 2
} else {
  for (const subject of checked) {
    // The lower-case opening word is mechanically checkable; the reviewer judges the imperative.
    if (
      typeof subject !== 'string' ||
      subject.length > 72 ||
      subject.endsWith('.') ||
      !SUBJECT.test(subject)
    ) {
      console.error(
        `Invalid commit subject: ${subject}. Use a Conventional Commit with a lowercase imperative description, at most 72 characters and no final period.`,
      )
      process.exitCode = 1
    }
  }
}
