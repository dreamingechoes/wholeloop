// The repository's hook and CI invoke the same script. Exercise its public command with a table.
import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { expect, it } from 'vitest'
import { run, tempDir, tempRepo } from '../helpers/temp.js'

function event(repo: string, payload: object) {
  const file = join(tempDir(), 'event.json')
  writeFileSync(file, JSON.stringify(payload))
  return spawnSync(process.execPath, [resolve('scripts/commit-subjects.mjs'), '--event', file], {
    cwd: repo,
    encoding: 'utf8',
  })
}

it.each([
  ['feat: add a command', true],
  ['fix(run): keep the spec in its checkout', true],
  ['ci(check)!: change the gate', true],
  ['docs: explain Node support', true],
  ['fix: Add a command', false],
  ['feature: add a command', false],
  ['fix: add a command.', false],
  ['fix: ', false],
  ['fix: add  a command', false],
  [`fix: ${'a'.repeat(68)}`, false],
  ['Merge branch main', false],
])('checks %j', (subject, ok) => {
  const result = spawnSync(
    process.execPath,
    ['scripts/commit-subjects.mjs', '--subjects', subject],
    { encoding: 'utf8' },
  )
  expect(result.status).toBe(ok ? 0 : 1)
})

// The forced branch and its missing former tip are independent of the fixture's default ref.
it.each(['fix: correct the subject', 'Invalid subject'])(
  'checks a forced push with a missing previous tip: %s',
  (subject) => {
    const repo = tempRepo()
    const base = run(repo, 'git', ['rev-parse', 'HEAD'])
    run(repo, 'git', ['switch', '-c', 'topic'])
    run(repo, 'git', ['commit', '--allow-empty', '-m', subject])
    const after = run(repo, 'git', ['rev-parse', 'HEAD'])
    const result = event(repo, {
      before: 'f'.repeat(40),
      after,
      forced: true,
      repository: { default_branch: 'main' },
    })
    expect(result.stdout.trim()).toBe(`Checked commit subjects in ${base}..${after}.`)
    expect(result.status).toBe(subject.startsWith('fix:') ? 0 : 1)
    if (!subject.startsWith('fix:'))
      expect(result.stderr).toContain(`Invalid commit subject: ${subject}.`)
  },
)

it('uses the introduced commits when the pushed default branch is already at after', () => {
  const repo = tempRepo()
  const base = run(repo, 'git', ['rev-parse', 'HEAD'])
  run(repo, 'git', ['commit', '--allow-empty', '-m', 'fix: repair the first subject'])
  const first = run(repo, 'git', ['rev-parse', 'HEAD'])
  run(repo, 'git', ['commit', '--allow-empty', '-m', 'docs: explain the change'])
  const after = run(repo, 'git', ['rev-parse', 'HEAD'])
  const result = event(repo, {
    before: 'f'.repeat(40),
    after,
    forced: true,
    repository: { default_branch: 'main' },
    commits: [{ id: first }, { id: after }],
  })
  expect(result.status, result.stderr).toBe(0)
  expect(result.stdout.trim()).toBe(`Checked commit subjects in ${after} --not ${base}.`)
})

const LONG = `fix: ${'a'.repeat(68)}`
/** A branch that the remote has, after main moved there with a subject that nobody can correct now. */
function joined() {
  const remote = tempDir()
  run(remote, 'git', ['init', '--quiet', '--bare', '--initial-branch=main'])
  const repo = tempRepo()
  const git = (...args: string[]) => run(repo, 'git', args)
  const commit = (subject: string) => git('commit', '--quiet', '--allow-empty', '-m', subject)
  git('remote', 'add', 'origin', remote)
  git('push', '--quiet', 'origin', 'main')
  git('switch', '--quiet', '-c', 'topic')
  commit('fix: repair the count')
  git('push', '--quiet', 'origin', 'topic')
  const before = git('rev-parse', 'HEAD')
  git('switch', '--quiet', 'main')
  commit(LONG)
  git('push', '--quiet', 'origin', 'main')
  const base = git('rev-parse', 'HEAD')
  git('switch', '--quiet', 'topic')
  git('merge', '--quiet', '--no-edit', 'main')
  const push = (ref = 'topic', previous = before) =>
    spawnSync(process.execPath, [resolve('scripts/commit-subjects.mjs'), '--push', 'origin'], {
      cwd: repo,
      encoding: 'utf8',
      input: `refs/heads/${ref} ${git('rev-parse', 'HEAD')} refs/heads/${ref} ${previous}\n`,
    })
  return { repo, git, commit, push, base }
}

it('lets a branch take what main has, and checks only what it adds', () => {
  const { repo, git, commit, push, base } = joined()
  expect(push().stderr).toBe('')
  expect(push('another', '0'.repeat(40)).stderr).toBe('')
  const request = () =>
    event(repo, {
      pull_request: {
        ...{ title: 'fix: repair the count', base: { sha: base } },
        head: { sha: git('rev-parse', 'HEAD') },
      },
    })
  expect(request()).toMatchObject({ status: 0, stderr: '' })
  commit('Repair the rest')
  for (const result of [push(), push('another', '0'.repeat(40)), request()]) {
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('Invalid commit subject: Repair the rest.')
    expect(result.stderr).not.toContain(LONG)
  }
})

it('refuses in main the title of a merge, where it would stay', () => {
  const { push, base } = joined()
  const result = push('main', base)
  expect(result.status).toBe(1)
  expect(result.stderr).toContain("Invalid commit subject: Merge branch 'main' into topic.")
})

it('reports an unreadable range once with exit 4', () => {
  const repo = tempRepo()
  const before = 'f'.repeat(40)
  const after = 'e'.repeat(40)
  const result = event(repo, { before, after, forced: true })
  expect(result.status).toBe(4)
  expect(result.stderr.trim()).toBe(
    `Could not read commit range ${before}..${after}. Run git fetch --all and inspect the range with git log.`,
  )
  expect(result.stdout).toBe('')
})

it('checks edits only on open pull requests and keeps every gate on new code', () => {
  const checks = readFileSync('.github/workflows/check.yml', 'utf8')
  expect(checks).toContain('types: [opened, synchronize, reopened]')
  expect(checks).not.toContain('edited')
  expect(checks).not.toContain('subjects:')
  expect(checks).toContain('branches: [main]')
  const subjects = readFileSync('.github/workflows/subjects.yml', 'utf8')
  expect(subjects).toContain('types: [opened, synchronize, reopened, edited]')
  expect(subjects).toContain('branches: [main]')
  expect(subjects).toContain(
    "if: github.event_name == 'push' || github.event.pull_request.state == 'open'",
  )
  expect(subjects).toContain('node scripts/commit-subjects.mjs --event "$GITHUB_EVENT_PATH"')
})
