// The local push and CI use the same subject rule. Event text and ref ranges are data, never shell.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const SUBJECT =
  /^(feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert)(\([\w./-]+\))?!?: [a-z]\S*(?: \S+)*$/
const zero = (sha) => /^0+$/.test(sha)

function subjects(...revisions) {
  const text = execFileSync('git', ['log', '--format=%s', ...revisions, '--'], { encoding: 'utf8' })
  return text.trimEnd() ? text.trimEnd().split('\n') : []
}

function eventSubjects(path) {
  const event = JSON.parse(readFileSync(path, 'utf8'))
  if (event.pull_request) {
    const { title, base, head } = event.pull_request
    return [title, ...subjects(`${base.sha}..${head.sha}`)]
  }
  if (!event.after || !event.before || zero(event.after)) return []
  return zero(event.before) ? subjects(event.after) : subjects(`${event.before}..${event.after}`)
}

function pushSubjects(remote) {
  return readFileSync(0, 'utf8')
    .trim()
    .split('\n')
    .filter(Boolean)
    .flatMap((line) => {
      const [, local, remoteRef, previous] = line.split(' ')
      if (!local || !previous || zero(local) || !remoteRef?.startsWith('refs/heads/')) return []
      // New branches only check outgoing commits. The remote already received the ancestor history.
      return zero(previous)
        ? subjects(local, '--not', `--remotes=${remote}`)
        : subjects(`${previous}..${local}`)
    })
}

const [mode, value, ...extra] = process.argv.slice(2)
const checked =
  mode === '--event' && value
    ? eventSubjects(value)
    : mode === '--push' && value
      ? pushSubjects(value)
      : mode === '--subjects'
        ? [value, ...extra]
        : null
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
