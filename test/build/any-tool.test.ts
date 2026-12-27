// The evidence of a build with a test tool that nobody has heard of (#640): its tests are named by a line
// that the project describes or by a report, and a new one still has to fail without its change.
import { mkdirSync, writeFileSync } from 'node:fs'
import { delimiter, dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { findRun } from '../../src/state/runs.js'
import { readRun } from '../../src/state/store.js'
import { specPath } from '../../src/workspace/paths.js'
import { SPEC } from '../helpers/flow.js'
import { isolatedClientEnv, memoryIo } from '../helpers/io.js'
import { run as git, repeatFixture, tempDir, tempRepo } from '../helpers/temp.js'

const SLUG = 'code-titles'
// A proof has one test in each line: its name, the file of its code, and what has to be there.
const PROVE = `for proofs in proofs/*.zz; do
  while IFS='|' read -r name file text; do
    if grep -q "$text" "$file" 2>/dev/null; then passed "$name"; else failed "$name"; bad=1; fi
  done < "$proofs"
done`
const PRINTS = `passed() { echo "DONE $1 in 3 ticks"; }
failed() { echo "BROKEN $1 in 4 ticks"; }
${PROVE}
exit \${bad:-0}
`
const WRITES = `mkdir -p out; report=out/report.xml
passed() { echo "<testcase name='$1' time='1'/>" >> $report; }
failed() { echo "<testcase name='$1'><failure>no</failure></testcase>" >> $report; }
echo '<testsuite>' > $report
${PROVE}
echo '</testsuite>' >> $report
echo "\${bad:-0} problems"
exit \${bad:-0}
`
const FORMAT = ['test-format', 'passed=DONE {name} in {any};failed=BROKEN {name} in {any}'] as const
const REPORT = ['test-report', 'out/*.xml'] as const
const CODES = 'code := first letters\n'
const CODED = 'codes a title|codes.zz|first letters\n'
const added = { 'codes.zz': CODES, 'proofs/codes.zz': CODED }

const started = repeatFixture(
  async () => {
    const root = tempRepo({
      '.wholeloop/config.json': JSON.stringify({
        approvals: 'spec',
        'test-paths': 'proofs/**',
        checks: [{ name: 'prove', command: '. "$WHOLELOOP_TEST_CASE/check"' }],
      }),
      '.gitignore': 'out/\n',
      'titles.zz': 'title := trim text\n',
      // The function of a test that was there before, which a criterion names by its words.
      'proofs/titles.zz': 'test_trims_titles|titles.zz|trim text\n',
    })
    const origin = tempDir()
    git(origin, 'git', ['init', '--quiet', '--bare', '--initial-branch=main'])
    git(root, 'git', ['remote', 'add', 'origin', origin])
    const own = isolatedClientEnv()
    const [store, folder] = [tempDir(), tempDir()]
    const env = {
      ...own,
      WHOLELOOP_HOME: store,
      PATH: [own.PATH].join(delimiter),
      WHOLELOOP_TEST_CASE: folder,
    }
    const wl = async (cwd: string, ...args: string[]) => {
      const io = memoryIo(cwd, env)
      const code = await run(args, io)
      return { code, out: [...io.stdout, ...io.stderr].join('\n') }
    }
    const ready = async (cwd: string, ...args: string[]) => {
      const { code, out } = await wl(cwd, ...args)
      expect(code, out).toBe(0)
    }
    writeFileSync(join(folder, 'check'), PRINTS)
    await ready(root, 'plan', 'start', SLUG, '--type', 'feat', 'Give each title a code')
    writeFileSync(
      specPath(root, SLUG),
      SPEC.replace(/slug: .*/, `slug: ${SLUG}`).replace(
        /- \[ \] .*checked by.*/,
        '- [ ] A title has a code — checked by test "codes a title"\n- [ ] Titles are trimmed — checked by test "trims titles"',
      ),
    )
    await ready(root, 'plan', 'approve', SLUG)
    await ready(root, 'build', 'start', SLUG)
    const state = findRun(store, root, SLUG)
    return {
      root,
      origin,
      store,
      folder,
      work: join(root, state?.worktree ?? ''),
      id: state?.id,
      wl,
      ready,
    }
  },
  ({ root, origin, store, folder }) => [root, origin, store, folder],
)

interface Case {
  files: Record<string, string>
  set?: readonly (readonly [string, string])[]
  check?: string
}
async function build({ files, set = [], check = PRINTS }: Case) {
  const { store, folder, work, id = '', wl, ready } = await started()
  // A build has its own copy of the shared settings.
  for (const [key, value] of set) await ready(work, 'config', 'set', key, value)
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(work, name)), { recursive: true })
    writeFileSync(join(work, name), text)
  }
  writeFileSync(join(folder, 'check'), check)
  const { code, out } = await wl(work, 'check', '--for', SLUG)
  const record = readRun(store, id).find((event) => event.type === 'check.recorded')
  const [criterion] = record?.criteria ?? []
  return { code, out, criterion, proof: criterion?.sensitivity?.[0] }
}

describe.each([
  ['a line of the project', FORMAT, PRINTS],
  ['a report', REPORT, WRITES],
] as const)('a tool that nobody knows, read by %s', (_, setting, check) => {
  it('proves a new test and its criterion', async () => {
    const { code, out, criterion, proof } = await build({ files: added, set: [setting], check })
    expect(code, out).toBe(0)
    expect(criterion).toMatchObject({ status: 'passed' })
    expect(proof).toMatchObject({ status: 'sensitive', change: 'passed', base: 'failed' })
  })

  it('stops a new test that passes without the change', async () => {
    const files = { 'codes.zz': CODES, 'proofs/codes.zz': 'codes a title|titles.zz|trim text\n' }
    const { code, criterion, proof } = await build({ files, set: [setting], check })
    expect(code).toBe(1)
    expect(criterion).toMatchObject({ status: 'failed' })
    expect(proof).toMatchObject({ status: 'insensitive', base: 'passed' })
  })
})

it.each([
  ['a function with those words', 'test_codes_a_title|codes.zz|first letters\n', PRINTS],
  [
    'the end of its group',
    'a title|codes.zz|first letters\n',
    // The tool puts the group before the name of this one.
    PRINTS.replaceAll(' $1 in', ' ${group}$1 in').replace(
      'if grep',
      'group=; [ "$name" != "a title" ] || group="codes "\n    if grep',
    ),
  ],
])('proves a test that its file writes as %s', async (_, proofs, check) => {
  const files = { 'codes.zz': CODES, 'proofs/codes.zz': proofs }
  const { code, out, criterion, proof } = await build({ files, set: [FORMAT], check })
  expect(code, out).toBe(0)
  expect(criterion).toMatchObject({ status: 'passed' })
  expect(proof).toMatchObject({ status: 'sensitive', base: 'failed' })
})

it('proves a test that stops the tool before it names any, as when it does not compile', async () => {
  const compiles = `for proofs in proofs/*.zz; do
  while IFS='|' read -r name file text; do [ -f "$file" ] || { echo "unknown $file"; exit 1; }; done < "$proofs"
done
${PRINTS}`
  const { code, out, proof } = await build({ files: added, set: [FORMAT], check: compiles })
  expect(code, out).toBe(0)
  expect(proof).toMatchObject({ status: 'sensitive', base: 'not reported' })
})

const old = '<testsuite><testcase name="codes a title"/></testsuite>'
it.each<[string, Case, string[]]>([
  [
    'a report from an earlier run',
    { files: { ...added, 'out/report.xml': old }, set: [REPORT], check: 'echo proven' },
    ['the report out/*.xml is from an earlier run'],
  ],
  [
    'a report that was not written',
    { files: added, set: [REPORT], check: 'echo proven' },
    ['this check did not write the report out/*.xml'],
  ],
  [
    'a report with a word that nobody knows',
    {
      files: added,
      set: [REPORT],
      check:
        "mkdir -p out; echo \"<testcase name='test_trims_titles'/><testcase name='codes a title' status='odd'/>\" > out/report.xml",
    },
    ['test "codes a title" ended as "odd" in prove', 'check the criterion by a command'],
  ],
  [
    'lines that nobody described',
    { files: added },
    ['cannot be confirmed', 'set test-report or test-format, or check the criterion by a command'],
  ],
  [
    'a test in the file of its code',
    {
      files: { 'codes.zz': CODES + CODED },
      set: [FORMAT],
      check: 'for name in "codes a title" test_trims_titles; do echo "DONE $name in 1 ticks"; done',
    },
    ['this test is in codes.zz, which test-paths does not name'],
  ],
  [
    'a project without files for its tests',
    { files: added, set: [FORMAT, ['test-paths', 'none']] },
    ['test-paths is none, so no test can be tried without the change'],
  ],
])('leaves unproven %s, and says why', async (_, change, says) => {
  const { code, out, criterion } = await build(change)
  expect(code).toBe(1)
  expect(criterion).toMatchObject({ status: 'unverified' })
  for (const text of says) expect(out).toContain(text)
})
