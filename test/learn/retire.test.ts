// The person retires a build's notes once they no longer apply, and lessons stop repeating them
// as guidance (#259).
import { expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { repoRoot } from '../../src/shared/git.js'
import { appendEvent, newRunId } from '../../src/state/store.js'
import { memoryIo } from '../helpers/io.js'
import { tempDir, tempRepo } from '../helpers/temp.js'

/** A build that fixed its own check, with the note it recorded. */
function noted(store: string, repo: string, slug: string, note: string) {
  const id = newRunId(slug)
  appendEvent(store, id, repo, { type: 'plan.started', slug, idea: slug, workType: 'feat' })
  appendEvent(store, id, repo, {
    type: 'build.started',
    branch: `feat/${slug}`,
    base: 'b',
    limit: 3,
  })
  appendEvent(store, id, repo, { type: 'build.noted', note })
}

function project() {
  const store = tempDir()
  const repo = tempRepo()
  const root = repoRoot(repo) ?? repo
  noted(store, root, 'cards-one', 'The session cannot build, so the check script builds the site')
  noted(store, root, 'cards-two', 'A literal match missed the rendered attribute')
  const wl = async (...args: string[]) => {
    const io = memoryIo(repo, { PATH: process.env.PATH, HOME: tempDir(), WHOLELOOP_HOME: store })
    const code = await run(args, io)
    return { code, out: io.stdout.join('\n'), err: io.stderr.join('\n') }
  }
  return { wl }
}

it('leaves retired notes out of wl lessons, still counting the build, and lists them in JSON', async () => {
  const { wl } = project()
  expect((await wl('lessons')).out).toContain('cards-one: The session cannot build')
  const retired = await wl('lessons', '--retire', 'cards-one', '--note', 'The build is allowed now')
  expect(retired.code, retired.err).toBe(0)
  expect(retired.out).toBe(
    'Retired 1 note of cards-one: The build is allowed now. Lessons no longer repeat them.',
  )
  const lessons = (await wl('lessons')).out
  expect(lessons).toContain('A build had to fix its own check, in 2 of 2 builds.')
  expect(lessons).not.toContain('The session cannot build')
  expect(lessons).toContain('cards-two: A literal match missed the rendered attribute')
  expect(JSON.parse((await wl('lessons', '--json')).out).retired).toEqual([
    {
      slug: 'cards-one',
      notes: ['The session cannot build, so the check script builds the site'],
      reason: 'The build is allowed now',
    },
  ])
})

it('keeps the first reason when retired twice', async () => {
  const { wl } = project()
  await wl('lessons', '--retire', 'cards-one', '--note', 'First reason')
  const again = await wl('lessons', '--retire', 'cards-one', '--note', 'Second reason')
  expect(again.out).toContain('cards-one: First reason.')
})

it.each([
  [['lessons', '--retire', 'cards-one'], 2, 'Say why the notes no longer apply'],
  [['lessons', '--note', 'why'], 2, '--note goes with --retire <build>.'],
  [['lessons', '--retire', 'cards-one', '--all', '--note', 'x'], 2, 'without --all'],
  [['lessons', '--retire', 'no-such-build', '--note', 'x'], 3, 'No work named no-such-build'],
])('refuses %j', async (args, code, message) => {
  const { wl } = project()
  const result = await wl(...args)
  expect(result.code).toBe(code)
  expect(result.err).toContain(message)
})
