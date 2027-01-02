// Work goes from its first command to its merge without wl adding a file to the person's checkout,
// and the scripts that criteria name are found from the person's folder (#463).
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { withLocationEnv } from '../../src/state/location.js'
import { findRun } from '../../src/state/runs.js'
import { SERVER } from '../helpers/app.js'
import { SLUG, SPEC, titleTests } from '../helpers/flow.js'
import {
  builtChange,
  COLLAPSE,
  contents,
  FILES,
  FIXED,
  type Person,
  person,
  usedRepository,
} from '../helpers/own-folder.js'
import { PRD, NAME as PRD_SLUG } from '../helpers/scopes.js'
import { run as sh } from '../helpers/temp.js'
import { fixture, idea } from '../run/headless-fixture.js'

const MERGED = JSON.stringify({
  state: 'MERGED',
  title: 'fix(titles): collapse spaces',
  url: 'https://github.com/example/fixture/pull/7',
  mergedAt: '2026-12-01T09:30:00Z',
  mergeCommit: { oid: 'abcdef1234567890' },
})

/** What a person sees change in their own checkout: nothing, until they pull the merge. */
const untouched = (repo: string, before: Record<string, string>) => {
  expect(contents(repo)).toEqual(before)
  expect(sh(repo, 'git', ['status', '--porcelain'])).toBe('')
  expect(sh(repo, 'git', ['branch', '--show-current'])).toBe('main')
}

it('takes a change from plan to merge and leaves the checkout as it was', async () => {
  const who = person()
  const repo = await usedRepository(who)
  const before = contents(repo)
  const { spec, worktree } = await builtChange(who, repo)
  expect(spec.startsWith(`${who.projects}/`)).toBe(true)
  expect(dirname(dirname(dirname(spec)))).toBe(dirname(dirname(worktree)))
  expect(JSON.parse(await who.wl(repo, 'open', SLUG, '--json'))).toMatchObject({
    folder: dirname(spec),
    checkout: worktree,
  })
  expect(await who.wl(repo, 'pr', SLUG)).toContain('https://github.com/example/fixture/pull/7')
  // The folder belongs to one person, so the pull request never names it.
  expect(readFileSync(join(who.gh.bin, 'body.md'), 'utf8')).not.toContain('my projects')
  expect(await who.wl(worktree, 'status')).toBe(await who.wl(repo, 'status'))
  untouched(repo, before)
  const release = who.io(repo, { FAKE_GH_VIEW: MERGED })
  expect(await run(['release', SLUG], release)).toBe(0)
  const clean = await who.wl(repo, 'clean', SLUG)
  expect(clean).toContain(`Removed worktree ${worktree}.`)
  expect(existsSync(worktree)).toBe(false)
  untouched(repo, before)
})

it('finds the script of a criterion in the build, after the release and as a kept check', async () => {
  const who = person()
  const repo = await usedRepository(who)
  const before = contents(repo)
  const script = `sh .wholeloop/work/${SLUG}/check.sh`
  const spec = SPEC.replace(
    '## Out of scope',
    `- [ ] The script agrees — checked by command \`${script}\`\n\n## Out of scope`,
  ).replace(
    '## Checks',
    `## Success\n- [ ] It still agrees — checked by command \`${script}\`\n\n## Checks`,
  )
  const planned = JSON.parse(
    await who.wl(repo, 'plan', 'start', SLUG, '--type', 'fix', 'Collapse spaces', '--json'),
  )
  writeFileSync(planned.spec, spec)
  // It reads the checkout it runs in, and passes with or without the change.
  writeFileSync(join(dirname(planned.spec), 'check.sh'), 'test -f titles.js && test -f "$0"\n')
  await who.wl(repo, 'plan', 'approve', SLUG)
  const { worktree } = JSON.parse(await who.wl(repo, 'build', 'start', SLUG, '--json'))
  writeFileSync(join(worktree, 'titles.test.js'), titleTests(COLLAPSE))
  writeFileSync(join(worktree, 'titles.js'), FIXED)
  expect(await who.wl(worktree, 'check', '--for', SLUG)).toContain(`${script}` + '" exited 0')
  await who.wl(worktree, 'build', 'commit', SLUG, '--message', 'fix(titles): collapse spaces')
  await who.wl(repo, 'pr', SLUG)
  expect(await run(['release', SLUG], who.io(repo, { FAKE_GH_VIEW: MERGED }))).toBe(0)
  await who.wl(repo, 'clean', SLUG)
  expect(await who.wl(repo, 'learn', SLUG, '--no-wait')).toContain('exited 0')
  const later = await who.wl(repo, 'plan', 'start', 'trim-tabs', 'Trim tabs too')
  expect(later).toContain('Kept: check.sh')
  untouched(repo, before)
})

it('runs the script of an app criterion from the base too, to see that it needs the change', async () => {
  const who = person()
  const repo = await usedRepository(who, { ...FILES, 'server.js': SERVER })
  await who.wl(repo, 'config', 'set', 'app-start', 'node server.js')
  await who.wl(repo, 'config', 'set', 'app-ready', '/health')
  await who.wl(repo, 'config', 'set', 'test-sensitivity', 'required')
  const before = contents(repo)
  const flow = `node .wholeloop/work/${SLUG}/flow.mjs`
  const planned = JSON.parse(
    await who.wl(repo, 'plan', 'start', SLUG, '--type', 'fix', 'Collapse spaces', '--json'),
  )
  const criteria = `## Acceptance criteria\n- [ ] The title collapses — checked by app command \`${flow}\`\n\n`
  writeFileSync(planned.spec, SPEC.replace(/## Acceptance criteria\n[\s\S]*?\n(?=## )/, criteria))
  writeFileSync(
    join(dirname(planned.spec), 'flow.mjs'),
    `import { appendFileSync } from 'node:fs'
const answer = await fetch(process.env.WHOLELOOP_APP_URL + '/title?value=a%20%20b')
const title = await answer.text()
appendFileSync(new URL('titles.log', import.meta.url), title + '\\n')
process.exit(title === 'a b' ? 0 : 1)
`,
  )
  await who.wl(repo, 'plan', 'approve', SLUG)
  const { worktree } = JSON.parse(await who.wl(repo, 'build', 'start', SLUG, '--json'))
  writeFileSync(join(worktree, 'titles.js'), FIXED)
  await who.wl(worktree, 'check', '--for', SLUG)
  const proofs = who.here(() => findRun(who.store, repo, SLUG))?.lastCheck?.criteria?.[0]
  expect(proofs?.appSensitivity).toMatchObject([{ status: 'sensitive' }])
  // A script that is not found also fails, so what it read from each side has to be here.
  const log = readFileSync(join(dirname(planned.spec), 'titles.log'), 'utf8')
  expect(log).toBe('a b\na  b\n')
  untouched(repo, before)
})

const kinds: [string, (who: Person, repo: string) => Promise<string>][] = [
  [
    'brief',
    async (who, repo) =>
      JSON.parse(await who.wl(repo, 'discover', 'start', 'old-cards', 'Which use it?', '--json'))
        .brief,
  ],
  [
    'frame',
    async (who, repo) =>
      JSON.parse(await who.wl(repo, 'frame', 'start', 'slow-exports', 'They time out', '--json'))
        .problem,
  ],
  [
    'initiative',
    async (who, repo) => {
      const { initiative } = JSON.parse(
        await who.wl(repo, 'plan', 'start', PRD_SLUG, '--type', 'initiative', 'Follow', '--json'),
      )
      writeFileSync(initiative, PRD)
      await who.wl(repo, 'plan', 'check', PRD_SLUG)
      return initiative
    },
  ],
  [
    'review',
    async (who, repo) => {
      sh(repo, 'git', ['switch', '--quiet', '--create', 'side'])
      sh(repo, 'git', ['commit', '--quiet', '--allow-empty', '-m', 'feat: side'])
      sh(repo, 'git', ['switch', '--quiet', 'main'])
      const { review } = JSON.parse(await who.wl(repo, 'review', 'start', 'side', '--json'))
      return review.folder
    },
  ],
]

it.each(kinds)('keeps the files of a %s out of the checkout', async (_kind, start) => {
  const who = person()
  const repo = await usedRepository(who)
  const before = contents(repo)
  const file = await start(who, repo)
  expect(file.startsWith(`${who.projects}/`)).toBe(true)
  untouched(repo, before)
})

it('takes a headless change to its draft and leaves the checkout as it was', async () => {
  const f = await fixture()
  const projects = join(f.store, 'my projects')
  const extra = { WHOLELOOP_WORKSPACE: 'user', WHOLELOOP_PROJECTS: projects }
  const before = contents(f.root)
  await f.invoke(
    ['policy', 'grant', '--without-walls', '--until', 'draft', '--preset', 'overnight'],
    extra,
  )
  const planned = await f.invoke(idea, extra)
  const { slug } = planned.result
  const done = await f.invoke(['run', slug, '--reply', 'I approve the spec as written.'], extra)
  expect(done, JSON.stringify(done.result)).toMatchObject({
    code: 0,
    result: { endpoint: 'draft' },
  })
  const state = withLocationEnv(f.environment(extra), () => findRun(f.store, f.root, slug))
  expect(state?.worktree?.startsWith(projects)).toBe(true)
  untouched(f.root, before)
})
