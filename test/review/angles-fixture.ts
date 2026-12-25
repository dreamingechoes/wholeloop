// A branch to review from several angles, with a client that answers what each case tells it.
import { readFileSync, writeFileSync } from 'node:fs'
import { delimiter, dirname, join } from 'node:path'
import { writeExecutable } from '../../measure/smoke/executable.js'
import { git } from '../../src/shared/git.js'
import { readReviews } from '../../src/state/reviews.js'
import { repeatFixture, tempDir } from '../helpers/temp.js'
import { fixture } from '../run/headless-fixture.js'

export const BRANCH = 'fix/spaces'
export type Fixture = Awaited<ReturnType<typeof fixture>>
/** titles.js changes in its second line. The ten lines after it stay as they were. */
const before = [
  'const none = 0',
  'const join = 1',
  ...Array.from({ length: 12 }, (_, i) => `// ${i}`),
]
const source = (lines: string[]) =>
  `${lines.join('\n')}\nmodule.exports = (value) => value.trim()\n`

export const branch = repeatFixture(
  async () => {
    const f = await fixture()
    writeExecutable(
      join(dirname(f.log), 'claude'),
      readFileSync('test/fixtures/run/opencode.mjs', 'utf8'),
    )
    writeFileSync(join(f.root, 'titles.js'), source(before))
    git(f.root, ['commit', '-qam', 'feat: prepare'])
    git(f.root, ['push', '-q', 'origin', 'HEAD'])
    git(f.root, ['switch', '-qc', BRANCH])
    writeFileSync(
      join(f.root, 'titles.js'),
      source(before.map((line, index) => (index === 1 ? "const join = ' '" : line))),
    )
    git(f.root, ['commit', '-qam', 'fix: collapse the spaces of a title'])
    git(f.root, ['switch', '-q', '-'])
    writeFileSync(f.log, '')
    return f
  },
  (f) => [f.root, f.remote, f.store, dirname(f.log), f.gh.bin],
)

export const FOUND = {
  level: 'serious',
  file: 'titles.js',
  line: 2,
  note: 'It joins with a space.',
}
export interface Told {
  findings?: Partial<typeof FOUND & { because: string }>[]
  rounds?: Partial<typeof FOUND & { asks: string; because: string }>[][]
  verdicts?: Record<string, string[]>
  /** One for each time that it is asked: the same for every finding, or one by its number. */
  verdictRounds?: (string[] | Record<string, string[]>)[]
  calls?: string[][]
  silent?: number
  hangs?: number
  edits?: boolean
  wait?: number
}
export const told = (angles: Record<string, Told>) => ({
  WHOLELOOP_TEST_ANGLES: JSON.stringify(angles),
})

/** What the fixture client wrote down, one entry for each thing it did. */
export const heard = (f: Pick<Fixture, 'log'>) =>
  readFileSync(f.log, 'utf8')
    .split('\n')
    .filter((line) => line.startsWith('{'))
    .map((line) => JSON.parse(line))
export const asked = (f: Fixture): string[] =>
  heard(f).flatMap(({ angle }) => (angle ? [angle] : []))
export const lastReview = (f: Fixture) => {
  const record = readReviews(f.store, f.root).at(-1)
  if (!record?.angles) throw new Error('No review from several angles was recorded.')
  return { ...record, angles: record.angles }
}

const GITLAB = 'https://gitlab.invalid/group/subgroup/fixture'
/** The request that a host has for the branch, and what anybody wrote on it. */
export async function requestOn(f: Fixture, host: 'github' | 'gitlab') {
  const [head, base] = [BRANCH, `${BRANCH}~1`].map((name) =>
    git(f.root, ['rev-parse', name]).trim(),
  )
  if (host === 'github') {
    const url = 'https://github.com/example/fixture/pull/7'
    git(f.root, ['remote', 'set-url', 'origin', 'https://github.com/example/fixture.git'])
    const view = {
      ...{ number: 7, state: 'OPEN', title: 'Tidy titles', url, body: 'Collapse the spaces.' },
      ...{ headRefName: BRANCH, headRefOid: head, baseRefName: 'main', baseRefOid: base },
      ...{ mergedAt: null, mergeCommit: null, reviews: [], comments: [] },
    }
    return {
      url,
      env: { FAKE_GH_VIEW: JSON.stringify(view) },
      written: () =>
        readFileSync(f.gh.log, 'utf8')
          .split('\n')
          .filter((line) => line.startsWith('["pr","comment"'))
          .map((line) => readFileSync(JSON.parse(line).at(-1), 'utf8')),
    }
  }
  const bin = tempDir()
  const [log, record] = [join(bin, 'glab.log'), join(bin, 'mr.json')]
  writeExecutable(join(bin, 'glab'), readFileSync('test/fixtures/glab.mjs', 'utf8'))
  const url = `${GITLAB}/-/merge_requests/7`
  writeFileSync(log, '')
  writeFileSync(
    record,
    JSON.stringify({
      ...{ iid: 7, web_url: url, state: 'opened', title: 'Tidy titles', draft: false },
      ...{ description: 'Collapse the spaces.', source_branch: BRANCH, target_branch: 'main' },
      ...{ sha: head, diff_refs: { base_sha: base }, merged_at: null, merge_commit_sha: null },
    }),
  )
  git(f.root, ['remote', 'set-url', 'origin', `${GITLAB}.git`])
  await f.invoke(['config', 'set', 'host', 'gitlab'])
  return {
    url,
    env: {
      GLAB_LOG: log,
      GLAB_RECORD: record,
      PATH: `${bin}${delimiter}${f.environment().PATH}`,
    },
    written: () =>
      readFileSync(log, 'utf8')
        .split('\n')
        .filter((line) => line.includes('/notes"') && line.includes('"POST"'))
        .map((line) => JSON.parse(line).body.body),
  }
}
