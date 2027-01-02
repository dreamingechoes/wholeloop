// Writes the records of an invented person with the commands of this version, so that every later one is
// tried with them (#785). Run it once for each version, with npm run keep-store. What it wrote is never changed.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { SUMMARY, specOf } from '../../src/rehearse/text.js'
import { CORRECT, NEW_TESTS } from '../../src/tour/project.js'
import { VERSION } from '../../src/version.js'
import { left } from './keep.js'
import { filesOf, type Texts, versionBefore, writeKept } from './kept.js'
import {
  type Computer,
  computer,
  MINUTE,
  type Opened,
  PROJECTS,
  type Project,
  project,
} from './person.js'

/** The plan of a person, until wl checked it. */
async function planned({ slug, person, root }: Opened) {
  const started = JSON.parse(
    await person('plan', 'start', slug, '--type', 'fix', 'Collapse repeated spaces', '--json'),
  ) as { spec: string }
  writeFileSync(resolve(root, started.spec), specOf({}).replace(/^slug: .*$/m, `slug: ${slug}`))
  await person('plan', 'check', slug)
}

/** Everything up to a draft, with a person who approves. */
async function published(opened: Opened) {
  const { slug, person, root } = opened
  await planned(opened)
  await person('plan', 'approve', slug)
  const { worktree } = JSON.parse(await person('build', 'start', slug, '--json')) as {
    worktree: string
  }
  const checkout = resolve(root, worktree)
  writeFileSync(join(checkout, 'titles.js'), CORRECT)
  writeFileSync(join(checkout, 'titles.test.js'), NEW_TESTS)
  writeFileSync(join(checkout, '.wholeloop', 'work', slug, 'summary.md'), SUMMARY)
  await person('check', '--for', slug)
  await person('build', 'commit', slug, '--message', 'fix(titles): collapse repeated spaces')
  await person('pr', slug, '--no-wait')
}

/** The last client that wl started, as its records name it. */
function clientOf(store: string): number {
  const found = filesOf(join(store, 'runs'))
    .filter((name) => name.endsWith('events.jsonl'))
    .flatMap((name) =>
      readFileSync(join(store, 'runs', name), 'utf8')
        .trim()
        .split('\n'),
    )
    .map((line) => JSON.parse(line) as { type: string; at: string; pid?: number })
    .filter(({ type }) => type === 'headless.client')
    .sort((a, b) => a.at.localeCompare(b.at))
  return found.at(-1)?.pid ?? 0
}

/** A turn is open when the computer goes off, so nothing of it can write anything down. */
async function goesOff({ root, env, change }: Opened, own: Computer) {
  change()
  own.wait(6)
  writeFileSync(own.at('pause-build'), '')
  const wl = spawn('wl', ['factory', '--json'], {
    ...{ cwd: root, env, stdio: 'ignore', detached: true },
  })
  const ended = once(wl, 'exit')
  const until = Date.now() + 2 * MINUTE
  // The client writes its process down a moment after it starts.
  const client = () => clientOf(own.store)
  while (!existsSync(own.at('paused')) || !client()) {
    if (Date.now() > until || wl.exitCode !== null)
      throw new Error('No turn was open to interrupt.')
    await new Promise((done) => setTimeout(done, 25))
  }
  process.kill(wl.pid ?? 0, 'SIGKILL')
  await ended
  process.kill(-client(), 'SIGKILL')
  rmSync(own.at('paused'))
}

const GRANT = ['--without-walls', '--tokens', '9000,90000', '--hours', '1,8', '--runs', '4']
/** With nobody who reads the result, as a night of work. */
const ALONE = [...GRANT, '--review', 'angles']

/** What the projects that go on without the person were given. */
export const GRANTS = {
  interrupted: ['--points', 'spec,result', '--expires', '30', ...ALONE],
  unrecorded: ['--points', 'spec,result', '--expires', '30', ...ALONE],
  merging: [
    ...['--until', 'merged', '--points', 'spec,result,ready,merge', '--merges', '1'],
    ...['--expires', '30', ...ALONE],
  ],
}

const STATES: Record<Project, (opened: Opened, own: Computer) => Promise<void>> = {
  async ended(opened, own) {
    await published(opened)
    const { invented, slug, person } = opened
    const { headRefOid, headRefName } = invented.pull()
    invented.git('merge', '--quiet', '--ff-only', String(headRefName))
    invented.git('push', '--quiet', 'origin', 'main')
    own.wait(30)
    invented.pull({
      ...{ state: 'MERGED', isDraft: false, mergeCommit: { oid: headRefOid } },
      mergedAt: '2026-12-01T12:00:00.000Z',
    })
    own.wait(120)
    await person('release', slug)
  },
  open: (opened) => published(opened),
  waiting: planned,
  async dropped(opened) {
    await planned(opened)
    await opened.person('drop', opened.slug, 'The titles are imported clean now')
  },
  async interrupted(opened, own) {
    // From here on nobody reads the result before its commit, so a review with a minimum has to.
    for (const [name, value] of [
      ['review-minimum', '8'],
      ['review-angles', 'correctness'],
    ] as const)
      await opened.person('config', 'set', name, value, '--user')
    await opened.person('policy', 'grant', ...GRANTS.interrupted)
    await goesOff(opened, own)
  },
  async unrecorded(opened) {
    await opened.person('policy', 'grant', ...GRANTS.unrecorded)
    writeFileSync(join(opened.bin, 'fault-ends-create'), '')
    let said = ''
    for (let looks = 0; looks < 6; looks += 1) {
      said += await opened.look()
      if (existsSync(join(opened.bin, 'pull.json'))) return
    }
    throw new Error(`The draft was not asked for:\n${said}`)
  },
  async expired(opened) {
    await opened.person('policy', 'grant', '--points', 'spec', '--expires', '1', ...GRANT)
  },
  async merging(opened) {
    await opened.person('policy', 'grant', ...GRANTS.merging)
  },
}

/** What the person has after all of it. */
async function written(cli: string): Promise<Texts> {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'wl-store-')))
  try {
    const own = computer(folder, cli)
    const opened: Opened[] = []
    for (const name of PROJECTS) {
      const one = project(folder, name, own)
      await STATES[name](one, own)
      opened.push(one)
    }
    return await left(folder, opened)
  } finally {
    rmSync(folder, { recursive: true, force: true, maxRetries: 5 })
  }
}

export async function main([given]: string[]): Promise<number> {
  const target = resolve(given ?? join('test', 'stores', VERSION))
  if (existsSync(target)) {
    console.error(`${target} already exists, and what a version wrote is never changed.`)
    return 3
  }
  const count = writeKept(target, VERSION, await written(resolve('dist', 'wl.mjs')))
  console.log(
    count
      ? `Wrote the records of ${VERSION} in ${target}: ${count} files that are not as before.`
      : `${VERSION} writes the same as ${versionBefore(VERSION)}, so there is nothing to keep.`,
  )
  return 0
}
