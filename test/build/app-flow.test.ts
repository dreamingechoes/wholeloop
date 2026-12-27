// Criteria checked by app command through wl itself (#411): approval refuses them until the app is
// declared, an attempt checks them against the running change, and the trial proves their need.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { withSetting } from '../../src/check/settings.js'
import { run } from '../../src/cli/run.js'
import { parseCriterion } from '../../src/plan/criteria.js'
import { findRun } from '../../src/state/runs.js'
import { specPath } from '../../src/workspace/paths.js'
import { PROBE, SERVER } from '../helpers/app.js'
import { fakeGh, titleTests } from '../helpers/flow.js'
import { memoryIo } from '../helpers/io.js'
import { tempDir, tempRepo } from '../helpers/temp.js'

const SLUG = 'collapse-task-titles'
const COLLAPSE = "test('collapses spaces', () => assert.equal(title('a  b'), 'a b'))"
const FIXED = "module.exports = (value) => value.trim().replace(/ +/g, ' ')\n"
const COLLAPSED =
  'Titles collapse repeated spaces — checked by app command `node probe.mjs GET /title?value=a%20%20b "a b"`'
const TRIMMED =
  'Titles stay trimmed — checked by app command `node probe.mjs GET /title?value=%20a%20 a`'
const FLOW = `Added tasks list their collapsed title — checked by app command "node .wholeloop/work/${SLUG}/flow.mjs"`

const spec = (criteria: string[], success = '') => `---
slug: ${SLUG}
type: fix
status: draft
---
# Collapse repeated spaces in task titles

## Goal
Task titles never contain repeated spaces.

## Acceptance criteria
${criteria.map((criterion) => `- [ ] ${criterion}`).join('\n')}
${success ? `\n## Success\n- [ ] ${success}\n` : ''}
## Checks
npm test
`

function repository(config: Record<string, unknown> = {}) {
  const repo = tempRepo({
    '.wholeloop/config.json': JSON.stringify({
      worktrees: 'off',
      checks: [{ name: 'test', command: 'node titles.test.js' }],
      ...config,
    }),
    'package.json': JSON.stringify({
      name: 'fixture',
      scripts: { test: 'node --test', dev: 'node server.js' },
    }),
    'titles.js': 'module.exports = (value) => value.trim()\n',
    'titles.test.js': titleTests(),
    'server.js': SERVER,
    'probe.mjs': PROBE,
  })
  const store = tempDir()
  // Detecting the settings asks whether gh is signed in, which must not reach the real one.
  const PATH = `${fakeGh().bin}${delimiter}${process.env.PATH}`
  const io = () => memoryIo(repo, { ...process.env, WHOLELOOP_HOME: store, PATH })
  return { repo, store, io }
}

async function planned(config: Record<string, unknown>, criteria: string[], success = '') {
  const fixture = repository(config)
  const started = fixture.io()
  await run(['plan', 'start', SLUG, '--type', 'fix', 'Collapse spaces in task titles'], started)
  writeFileSync(specPath(fixture.repo, SLUG), spec(criteria, success))
  return { ...fixture, started: started.stdout.join('\n') }
}

describe('app criteria through wl', () => {
  it('are refused by plan check and approval until app-start is set, naming the command', async () => {
    const { io } = await planned({}, [COLLAPSED, 'Tests pass — checked by command "npm test"'])
    const problem =
      'Acceptance criterion 1 is checked by app command, but this repository has no app-start. Ask the person how the app starts on $PORT, then run wl config set app-start "npm run dev".'
    for (const [step, code] of [
      ['check', 1],
      ['approve', 3],
    ] as const) {
      const out = io()
      expect(await run(['plan', step, SLUG], out)).toBe(code)
      expect([...out.stdout, ...out.stderr].join('\n')).toContain(problem)
    }
  })

  it('refuse an app command in Success, which is read after release', async () => {
    const { io } = await planned({ 'app-start': 'node server.js' }, [COLLAPSED], TRIMMED)
    const out = io()
    expect(await run(['plan', 'approve', SLUG], out)).toBe(3)
    expect([...out.stdout, ...out.stderr].join('\n')).toContain(
      'Success check 1 is checked by app command, which runs only during the build. Check Success against the production origin with — checked by command "<command>".',
    )
  })

  it('pass against the running change in spec order, and the trial records what needs the change', async () => {
    const { repo, store, io, started } = await planned(
      { 'app-start': 'node server.js', 'app-ready': '/health' },
      [COLLAPSED, TRIMMED, FLOW],
    )
    expect(started).toContain(
      'App: node server.js, ready at /health. A criterion can check the running change — checked by app command "<command>", with WHOLELOOP_APP_URL.',
    )
    expect(await run(['plan', 'approve', SLUG], io())).toBe(0)
    expect(await run(['build', 'start', SLUG], io())).toBe(0)
    writeFileSync(join(repo, 'titles.test.js'), titleTests(COLLAPSE))
    writeFileSync(join(repo, 'titles.js'), FIXED)
    // The flow adds a task, then reads it back from the list: state carries between requests.
    writeFileSync(
      join(repo, '.wholeloop', 'work', SLUG, 'flow.mjs'),
      `const base = process.env.WHOLELOOP_APP_URL
await fetch(base + '/tasks?title=' + encodeURIComponent(' Buy  milk '), { method: 'POST' })
const list = await (await fetch(base + '/tasks')).json()
process.exit(list.join() === 'Buy milk' ? 0 : 1)
`,
    )
    const listed = io()
    expect(await run(['check', '--list', '--for', SLUG], listed)).toBe(0)
    expect(listed.stdout.join('\n')).toContain(
      `App criterion commands, in order, against the running app:\n  node probe.mjs GET /title?value=a%20%20b "a b"\n  node probe.mjs GET /title?value=%20a%20 a\n  node .wholeloop/work/${SLUG}/flow.mjs`,
    )
    const checked = io()
    expect(await run(['check', '--for', SLUG], checked), checked.stdout.join('\n')).toBe(0)
    const criteria = findRun(store, repo, SLUG)?.lastCheck?.criteria ?? []
    expect(criteria.map(({ status }) => status)).toEqual(['passed', 'passed', 'passed'])
    expect(
      criteria.map(({ appSensitivity }) => appSensitivity?.map(({ status }) => status)),
    ).toEqual([['sensitive'], ['kept'], ['sensitive']])
    expect(criteria[0]?.evidence).toMatch(
      /^app command `node probe\.mjs GET \/title\?value=a%20%20b "a b"` exited 0 in \d+\.\ds against the running app; app command `node probe\.mjs GET \/title\?value=a%20%20b "a b"` fails without the change, passes with it$/,
    )
    expect(criteria[1]?.evidence).toContain(
      'app command "node probe.mjs GET /title?value=%20a%20 a" passes with and without the change',
    )
  })

  it('config detect proposes app-start from a dev script without applying it, and doctor shows it', async () => {
    const { repo, io } = repository()
    const before = readFileSync(join(repo, '.wholeloop', 'config.json'), 'utf8')
    const detected = io()
    expect(await run(['config', 'detect'], detected)).toBe(0)
    expect(detected.stdout.join('\n')).toContain(
      'App: npm run dev. If it serves the app on $PORT, use wl config set app-start "npm run dev" to check criteria against the running change.',
    )
    expect(readFileSync(join(repo, '.wholeloop', 'config.json'), 'utf8')).toBe(before)
    const unset = io()
    await run(['doctor', '--json'], unset)
    expect(JSON.parse(unset.stdout.join('')).findings).toContainEqual({
      name: 'app',
      ok: true,
      detail: 'none (default): app criteria need wl config set app-start "<command>"',
    })
    expect(await run(['config', 'set', 'app-start', 'npm run dev'], io())).toBe(0)
    const set = io()
    await run(['doctor', '--json'], set)
    expect(JSON.parse(set.stdout.join('')).findings).toContainEqual({
      name: 'app',
      ok: true,
      detail: 'npm run dev, ready at / within 60s (repository)',
    })
    const again = io()
    await run(['config', 'detect', '--json'], again)
    expect(JSON.parse(again.stdout.join('')).appStart).toBeUndefined()
    expect(existsSync(join(repo, '.wholeloop', 'config.json'))).toBe(true)
  })
})

describe('the app command form and its settings', () => {
  it('joins an app command with other checks', () => {
    expect(
      parseCriterion(
        'It works — checked by test "works" and app command `node probe.mjs GET / ok`',
      ),
    ).toEqual({
      text: 'It works',
      checks: [
        { kind: 'test', name: 'works' },
        { kind: 'app', command: 'node probe.mjs GET / ok' },
      ],
    })
  })

  it.each([
    ['app-ready', '/ http://127.0.0.1:4000/health', '/ http://127.0.0.1:4000/health'],
    ['app-ready', 'http://localhost:3000/', 'http://localhost:3000/'],
    ['app-timeout', '120', 120],
  ])('accepts %s %s', (key, value, stored) => {
    expect(withSetting(null, key, value)).toEqual({ config: { [key]: stored } })
  })

  it.each([
    ['app-ready', 'https://example.com/health'],
    ['app-ready', '//example.com'],
    ['app-timeout', '0'],
    ['app-timeout', '601'],
    ['app-start', ' '],
  ])('refuses %s %s', (key, value) => {
    expect(withSetting(null, key, value)).toHaveProperty('problem')
  })
})
