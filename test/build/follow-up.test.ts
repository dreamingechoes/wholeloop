// A committed build takes a follow-up commit on its own branch, through the same gate, and its
// open pull request receives it (#76).
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { findRun } from '../../src/state/runs.js'
import { specPath } from '../../src/workspace/paths.js'
import { committedBuild, SLUG, titleTests } from '../helpers/flow.js'
import { repeatFixture, run as sh } from '../helpers/temp.js'

const OPEN = JSON.stringify([
  { url: 'https://github.com/example/fixture/pull/7', number: 7, isDraft: true },
])
const createCalls = (log: string) =>
  existsSync(log)
    ? readFileSync(log, 'utf8')
        .trim()
        .split('\n')
        .filter((line) => line.startsWith('["pr","create"'))
    : []

async function prepareReopened() {
  const context = await committedBuild()
  const { repo, store, io } = context
  expect(await run(['pr', SLUG], io())).toBe(0)
  const first = sh(repo, 'git', ['rev-parse', 'HEAD'])
  const start = io()
  expect(await run(['build', 'start', SLUG], start)).toBe(0)
  expect(start.stdout.join('\n')).toContain(
    `Reopened ${SLUG} on fix/${SLUG} for a follow-up to ${first.slice(0, 7)}.`,
  )
  return { ...context, first, state: () => findRun(store, repo, SLUG) }
}

const reopened = repeatFixture(prepareReopened, ({ repo, remote, store, gh }) => [
  repo,
  remote,
  store,
  gh.bin,
])

/** The person changes a criterion of the approved spec and approves it again. */
async function reapprove(
  repo: string,
  io: () => ReturnType<Awaited<ReturnType<typeof committedBuild>>['io']>,
) {
  const file = specPath(repo, SLUG)
  writeFileSync(
    file,
    readFileSync(file, 'utf8').replace('## Out of scope', 'Reviewed again.\n\n## Out of scope'),
  )
  expect(await run(['plan', 'approve', SLUG], io())).toBe(0)
}

describe('a follow-up on a committed build', () => {
  it('reopens when its spec was approved again, and reaches the open pull request (#151)', async () => {
    const { repo, gh, io, first, state } = await reopened()
    await reapprove(repo, io)
    expect(state()?.phase).toBe('approved')
    const start = io()
    expect(await run(['build', 'start', SLUG], start)).toBe(0)
    expect(start.stdout.join('\n')).toContain(
      `Reopened ${SLUG} on fix/${SLUG} for a follow-up to ${first.slice(0, 7)}.`,
    )
    expect(state()?.phase).toBe('building')
    writeFileSync(
      join(repo, 'titles.test.js'),
      titleTests(
        "test('collapses spaces', () => assert.equal(title('a  b'), 'a b'))",
        "test('collapses long runs', () => assert.equal(title('a     b'), 'a b'))",
      ),
    )
    expect(await run(['check', '--for', SLUG], io())).toBe(0)
    expect(await run(['build', 'finish', SLUG], io())).toBe(0)
    expect(
      await run(['build', 'commit', SLUG, '--message', 'test(titles): cover long runs'], io()),
    ).toBe(0)
    expect(await run(['pr', SLUG], io({ FAKE_GH_EXISTING: OPEN }))).toBe(0)
    expect(createCalls(gh.log)).toHaveLength(1)
    expect(state()?.phase).toBe('in review')
  })

  it('resumes when its spec was approved again before the commit (#151)', async () => {
    const { repo, store, io } = await committedBuild()
    // A second change from the default branch, stopped during its build.
    sh(repo, 'git', ['switch', '--quiet', 'main'])
    const slug = 'trim-more'
    await run(['plan', 'start', slug, '--type', 'fix', 'Trim more'], io())
    const file = specPath(repo, slug)
    writeFileSync(
      file,
      readFileSync(specPath(repo, SLUG), 'utf8').replace(`slug: ${SLUG}`, `slug: ${slug}`),
    )
    expect(await run(['plan', 'approve', slug], io())).toBe(0)
    expect(await run(['build', 'start', slug], io())).toBe(0)
    writeFileSync(
      file,
      readFileSync(file, 'utf8').replace('## Out of scope', 'Reviewed again.\n\n## Out of scope'),
    )
    expect(await run(['plan', 'approve', slug], io())).toBe(0)
    expect(await run(['build', 'start', slug], io())).toBe(0)
    expect(findRun(store, repo, slug)?.phase).toBe('building')
    writeFileSync(
      join(repo, 'titles.test.js'),
      titleTests("test('collapses spaces', () => assert.equal(title('a  b'), 'a b'))"),
    )
    writeFileSync(
      join(repo, 'titles.js'),
      "module.exports = (value) => value.trim().replace(/ +/g, ' ')\n",
    )
    expect(await run(['check', '--for', slug], io())).toBe(0)
  })

  it('passes a new attempt, commits on the same branch and reaches the open pull request', async () => {
    const { repo, remote, gh, io, first, state } = await reopened()
    expect(state()?.phase).toBe('building')
    writeFileSync(
      join(repo, 'titles.test.js'),
      titleTests(
        "test('collapses spaces', () => assert.equal(title('a  b'), 'a b'))",
        "test('collapses long runs', () => assert.equal(title('a     b'), 'a b'))",
      ),
    )
    expect(await run(['check', '--for', SLUG], io())).toBe(0)
    const finish = io()
    expect(await run(['build', 'finish', SLUG], finish)).toBe(0)
    expect(finish.stdout.join('\n')).not.toContain('Also on this branch')
    expect(
      await run(['build', 'commit', SLUG, '--message', 'test(titles): cover long runs'], io()),
    ).toBe(0)
    const second = sh(repo, 'git', ['rev-parse', 'HEAD'])
    expect(sh(repo, 'git', ['rev-parse', 'HEAD^'])).toBe(first)
    expect(sh(repo, 'git', ['log', '-1', '--format=%B'])).toContain(
      `Follows up ${first.slice(0, 7)}.`,
    )
    expect(state()?.buildCommits).toEqual([first, second])

    const pr = io({ FAKE_GH_EXISTING: OPEN })
    expect(await run(['pr', SLUG], pr)).toBe(0)
    expect(pr.stdout.join('')).toBe(
      `Pushed the follow-up ${second.slice(0, 7)} to the open pull request: https://github.com/example/fixture/pull/7`,
    )
    expect(sh(remote, 'git', ['rev-parse', `fix/${SLUG}`])).toBe(second)
    expect(createCalls(gh.log)).toHaveLength(1)
    expect(state()?.phase).toBe('in review')

    // The description now describes the build as it stands (#82).
    const body = readFileSync(join(gh.bin, 'edited.md'), 'utf8')
    expect(body).toContain('- `titles.test.js`: modified, +2')
    expect(body).toContain(
      `## Follow-ups\nCommits after the first one, each through the same checks and criteria:\n- ${second.slice(0, 7)} test(titles): cover long runs\n`,
    )
    expect(body).toContain('Passed on attempt 1 of 3 of follow-up 1.')
  })

  it('says how to retry when the description cannot be updated, keeping the push', async () => {
    const { repo, remote, io, state } = await reopened()
    writeFileSync(join(repo, 'NOTES.md'), 'Follow-up.\n')
    expect(await run(['check', '--for', SLUG], io())).toBe(0)
    expect(await run(['build', 'commit', SLUG, '--message', 'docs(titles): add notes'], io())).toBe(
      0,
    )
    const out = io({ FAKE_GH_EXISTING: OPEN, FAKE_GH_EDIT: 'fail' })
    expect(await run(['pr', SLUG], out)).toBe(3)
    expect(out.stderr.join('')).toBe(
      `gh could not update the description of https://github.com/example/fixture/pull/7: HTTP 502: Bad Gateway\nNext: wl pr ${SLUG} --update, once the cause is fixed.`,
    )
    expect(sh(remote, 'git', ['rev-parse', `fix/${SLUG}`])).toBe(
      sh(repo, 'git', ['rev-parse', 'HEAD']),
    )
    expect(state()?.phase).toBe('in review')
    const retry = io({ FAKE_GH_EXISTING: OPEN })
    expect(await run(['pr', SLUG], retry)).toBe(0)
  })

  it('gets its own attempts, even when the build used every one', async () => {
    const { repo, io, state } = await reopened()
    expect(state()?.attempts).toBe(0)
    // Fail every attempt of the follow-up but the last, which must still be allowed to run.
    writeFileSync(join(repo, 'titles.test.js'), titleTests("test('something else', () => {})"))
    expect(await run(['check', '--for', SLUG], io())).toBe(1)
    expect(await run(['check', '--for', SLUG], io())).toBe(1)
    writeFileSync(
      join(repo, 'titles.test.js'),
      titleTests("test('collapses spaces', () => assert.equal(title('a  b'), 'a b'))"),
    )
    writeFileSync(join(repo, 'NOTES.md'), 'Follow-up.\n')
    const third = io()
    expect(await run(['check', '--for', SLUG], third)).toBe(0)
    expect(third.stdout.join('\n')).toContain('Attempt 3 of 3.')
    expect(state()?.history.map((entry) => [entry.followUp, entry.attempt, entry.passed])).toEqual([
      [0, 1, true],
      [1, 1, false],
      [1, 2, false],
      [1, 3, true],
    ])
    expect(
      await run(['build', 'commit', SLUG, '--message', 'docs(titles): note the follow-up'], io()),
    ).toBe(0)
    expect(sh(repo, 'git', ['log', '-1', '--format=%B'])).toContain(
      'passed on attempt 3 of 3 of this follow-up.',
    )
  })

  it('still refuses to commit a follow-up whose criterion failed', async () => {
    const { repo, io } = await reopened()
    writeFileSync(join(repo, 'titles.test.js'), titleTests("test('something else', () => {})"))
    expect(await run(['check', '--for', SLUG], io())).toBe(1)
    const out = io()
    expect(
      await run(['build', 'commit', SLUG, '--message', 'test(titles): rename a test'], out),
    ).toBe(3)
    expect(out.stderr.join('')).toContain('a criterion did not')
  })
})
