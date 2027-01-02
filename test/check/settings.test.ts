// Preferences are settings with defaults, changed with wl config set (#55, #56).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { DEFAULT_TEST_PATHS } from '../../src/check/settings/checks.js'
import { SETTING_KEYS, SETTING_MOMENTS, withSetting } from '../../src/check/settings.js'
import { run } from '../../src/cli/run.js'
import { findRun } from '../../src/state/runs.js'
import { specPath } from '../../src/workspace/paths.js'
import { fakeGh, SLUG, SPEC, titleTests } from '../helpers/flow.js'
import { memoryIo } from '../helpers/io.js'
import { person } from '../helpers/own-folder.js'
import { run as sh, tempDir, tempRepo } from '../helpers/temp.js'

describe('withSetting', () => {
  it('keeps the order and the model of each replacement reader and rejects a missing client', () => {
    expect(withSetting({}, 'reader-fallback', 'first, next:local/fine:4')).toEqual({
      config: { 'reader-fallback': 'first,next:local/fine:4' },
    })
    for (const bad of ['one,', ':model', 'one:', 'one,,two', 'one,--bad', 'one:two words']) {
      expect(withSetting({}, 'reader-fallback', bad)).toMatchObject({
        problem: expect.stringContaining('reader-fallback'),
      })
    }
  })

  it.each([
    ['approvals', 'spec', { approvals: 'spec' }],
    ['approvals', 'none', { approvals: 'none' }],
    ['approvals', 'spec-and-result', { approvals: 'spec-and-result' }],
    ['branch', '{issue}-{slug}', { branch: '{issue}-{slug}' }],
    ['limit', '5', { limit: 5 }],
    ['reserved-for', 'hard, normal', { 'reserved-for': 'normal,hard' }],
    ['verify', 'criteria', { verify: 'criteria' }],
    ['verify', 'standard', { verify: 'standard' }],
    ['verify', 'thorough', { verify: 'thorough' }],
    ['site', 'https://example.com/', { site: 'https://example.com' }],
  ])('sets %s to %s', (key, value, expected) => {
    expect(withSetting({ checks: [] }, key, value)).toEqual({ config: { checks: [], ...expected } })
  })

  it.each([
    ['site', 'file:///example', 'site needs an HTTP or HTTPS origin, such as https://example.com.'],
    [
      'site',
      'https://example.com/path',
      'site needs an HTTP or HTTPS origin, such as https://example.com.',
    ],
    ['approvals', 'always', 'approvals must be one of spec-and-result, spec, none.'],
    ['branch', '{type}/work', 'branch must contain {slug}, such as {type}/{issue}-{slug}.'],
    ['limit', '0', 'limit must be a whole number of attempts, 1 or more.'],
    ['reserved-limit', '11', 'reserved-limit must be a whole number, 1 to 10.'],
    [
      'reserved-for',
      'hard,huge',
      'reserved-for takes some of easy, normal, hard, separated by commas.',
    ],
    ['limit', '2.5', 'limit must be a whole number of attempts, 1 or more.'],
    ['verify', 'browser', 'verify must be one of criteria, standard, thorough.'],
    [
      'colour',
      'blue',
      'Unknown setting colour. The settings are approvals, branch, verify, limit, research-budget, research-sources, plan-budget, prd-budget, goal-readings, goal-patience, goal-files, chain, checkpoints, site, preview-header, run-client, run-model, plan-client, plan-model, build-client, build-model, build-easy-client, build-easy-model, build-hard-client, build-hard-model, escalate, guides, run-review, flow, qa, qa-rounds, qa-client, qa-model, qa-tests-client, qa-tests-model, qa-refute-client, qa-refute-model, qa-readers, reader-fallback, review-client, review-model, review-angles, review-parallel, review-minimum, review-rounds, reserved-rounds, reserve-client, reserve-model, reserved-limit, reserved-for, plan-angles, plan-minimum, plan-rounds, decision-against, against-client, against-model, review-refute-client, review-refute-model, verify-research, research-angles, research-parallel, research-required, research-client, research-model, worktrees, workspace, spec-template, prd-template, pr-template, issue-template, signal-template, attribution, signals-action, signals-details, signals-interval, queue-order, queue-priorities, queue-incomplete, queue-states, queue-assigned, queue-authors, queue-signals, queue-goals, factory-interval, factory-parallel, factory-restarts, factory-pause-after, factory-fallback, merge-method, merge-wait, merge-watch, expose-wait, expose-interval, policy-person, policy-rehearsal, proof-folder, notify-about, notify-before, notify-quiet, notify-summary, terminal, agent-programs, setup, format, worktree-links, turn-silence, turn-env, check-files, rewritten-files, test-paths, test-report, test-format, host, app-start, app-ready, app-timeout, test-sensitivity.',
    ],
  ])('refuses %s %s', (key, value, problem) => {
    expect(withSetting(null, key, value)).toEqual({ problem })
  })
})

describe('wl config set and show', () => {
  const repo = () => {
    const dir = tempRepo({ 'package.json': JSON.stringify({ scripts: { test: 'node --test' } }) })
    return { dir, io: () => memoryIo(dir, {}) }
  }

  it('puts every setting under one moment', () => {
    const listed = SETTING_MOMENTS.flatMap(({ keys }) => keys)
    expect([...listed].sort()).toEqual([...SETTING_KEYS].sort())
  })

  it('says first what was changed and which layer sets it', async () => {
    const who = person()
    const dir = tempRepo()
    await who.wl(dir, 'config', 'set', 'chain', 'off')
    await who.wl(dir, 'config', 'set', 'limit', '5', '--shared')
    await who.wl(dir, 'config', 'set', 'build-model', 'small', '--user')
    await who.wl(dir, 'config', 'bind', 'tasks.queue', 'command', 'list')
    const shown = await who.wl(dir, 'config', 'show')
    expect(shown.split('\n').slice(0, 5)).toEqual([
      'Changed',
      '  limit        5  (.wholeloop/config.json)',
      '  chain        off  (your settings for this repository)',
      '  build-model  small  (your settings for every repository)',
      `${SETTING_KEYS.length - 3} settings keep their default. wl config show --all lists them.`,
    ])
    expect(shown.split('\n').length).toBeLessThanOrEqual(20)
    expect(shown).toContain('  tasks.queue: command · list')
    expect(shown).not.toContain('unbound')
    const every = await who.wl(dir, 'config', 'show', '--all')
    expect(every).toContain('  limit                 5  (.wholeloop/config.json)')
    expect(every).toContain('  notify.person: unbound')
  })

  it('shows defaults, then what the file sets', async () => {
    const { dir, io } = repo()
    const rest = [
      'Headless plan: claude with its default model (the default client).',
      'Headless build: claude with its default model (the default client).',
      'Setup for a new worktree: none.',
      'Checks: detected from the project; declare them with wl config add-check.',
    ]
    const before = io()
    expect(await run(['config', 'show'], before)).toBe(0)
    const count = SETTING_KEYS.length
    expect(before.stdout.join('\n')).toBe(
      [
        'Changed',
        '  Nothing.',
        `${count} settings keep their default. wl config show --all lists them.`,
        '',
        ...rest,
      ].join('\n'),
    )
    const every = io()
    expect(await run(['config', 'show', '--all'], every)).toBe(0)
    expect(every.stdout.join('\n')).toBe(
      [
        'Settings (.wholeloop/config.json):',
        'Queue',
        '  queue-order           source  (default)',
        '  queue-priorities      urgent,high,normal,low  (default)',
        '  queue-incomplete      ask  (default)',
        '  queue-states          none  (default)',
        '  queue-assigned        skip  (default)',
        '  queue-authors         writers  (default)',
        '  queue-signals         after  (default)',
        '  queue-goals           after  (default)',
        'Signals',
        '  signal-template       built-in  (default)',
        '  signals-action        list  (default)',
        '  signals-details       off  (default)',
        '  signals-interval      15  (default)',
        'Factory',
        '  factory-interval      5  (default)',
        '  factory-parallel      1  (default)',
        '  factory-restarts      5  (default)',
        '  factory-pause-after   3  (default)',
        '  factory-fallback      unset  (default)',
        '  merge-method          detect  (default)',
        '  merge-wait            60  (default)',
        '  merge-watch           60  (default)',
        '  expose-wait           24  (default)',
        '  expose-interval       15  (default)',
        '  policy-person         none  (default)',
        '  policy-rehearsal      offer  (default)',
        '  notify-about          parked,policy,paused,goal  (default)',
        '  notify-before         24  (default)',
        '  notify-quiet          none  (default)',
        '  notify-summary        day  (default)',
        '  agent-programs        none  (default)',
        'Plan',
        '  approvals             spec-and-result  (default)',
        '  branch                {type}/{issue}-{slug}  (default)',
        '  verify                standard  (default)',
        '  research-budget       30000  (default)',
        '  research-sources      unset  (default)',
        '  plan-budget           10000  (default)',
        '  prd-budget            25000  (default)',
        '  run-client            unset  (default)',
        '  run-model             unset  (default)',
        '  plan-client           unset  (default)',
        '  plan-model            unset  (default)',
        '  guides                unset  (default)',
        '  flow                  light  (default)',
        '  plan-angles           criteria,scope,facts  (default)',
        '  plan-minimum          none  (default)',
        '  plan-rounds           2  (default)',
        '  verify-research       off  (default)',
        '  research-angles       off  (default)',
        '  research-parallel     6  (default)',
        '  research-required     unset  (default)',
        '  research-client       unset  (default)',
        '  research-model        unset  (default)',
        '  spec-template         built-in  (default)',
        '  prd-template          built-in  (default)',
        '  issue-template        built-in  (default)',
        'Goals',
        '  goal-readings         3  (default)',
        '  goal-patience         2  (default)',
        '  goal-files            none  (default)',
        'Build',
        '  limit                 3  (default)',
        '  chain                 on  (default)',
        '  build-client          unset  (default)',
        '  build-model           unset  (default)',
        '  build-easy-client     unset  (default)',
        '  build-easy-model      unset  (default)',
        '  build-hard-client     unset  (default)',
        '  build-hard-model      unset  (default)',
        '  escalate              on  (default)',
        '  worktrees             on  (default)',
        '  attribution           drop  (default)',
        '  setup                 detect  (default)',
        '  format                detect  (default)',
        '  worktree-links        none  (default)',
        '  turn-silence          auto  (default)',
        '  turn-env              none  (default)',
        '  check-files           none  (default)',
        '  rewritten-files       none  (default)',
        `  test-paths            ${DEFAULT_TEST_PATHS}  (default)`,
        '  test-report           none  (default)',
        '  test-format           detect  (default)',
        '  app-start             unset  (default)',
        '  app-ready             /  (default)',
        '  app-timeout           60  (default)',
        '  test-sensitivity      required  (default)',
        'Review',
        '  run-review            off  (default)',
        '  qa                    off  (default)',
        '  qa-rounds             4  (default)',
        '  qa-client             unset  (default)',
        '  qa-model              unset  (default)',
        '  qa-tests-client       unset  (default)',
        '  qa-tests-model        unset  (default)',
        '  qa-refute-client      unset  (default)',
        '  qa-refute-model       unset  (default)',
        '  qa-readers            3  (default)',
        '  reader-fallback       unset  (default)',
        '  review-client         unset  (default)',
        '  review-model          unset  (default)',
        '  review-angles         correctness,security,guidelines,tests  (default)',
        '  review-parallel       4  (default)',
        '  review-minimum        none  (default)',
        '  review-rounds         3  (default)',
        '  reserved-rounds       2  (default)',
        '  reserve-client        unset  (default)',
        '  reserve-model         unset  (default)',
        '  reserved-limit        3  (default)',
        '  reserved-for          easy,normal,hard  (default)',
        '  review-refute-client  unset  (default)',
        '  review-refute-model   unset  (default)',
        '  pr-template           detect  (default)',
        '  host                  github  (default)',
        'Release',
        '  checkpoints           none  (default)',
        '  site                  unset  (default)',
        '  preview-header        none  (default)',
        '  decision-against      off  (default)',
        '  against-client        unset  (default)',
        '  against-model         unset  (default)',
        'Where things live and how they look',
        '  workspace             user  (default)',
        '  proof-folder          none  (default)',
        '  terminal              rich  (default)',
        ...rest.slice(0, 2),
        'Review from several angles: claude with its default model (the default client), for correctness, security, guidelines, tests and the second look.',
        ...rest.slice(2),
        'Bindings:',
        '  prd.import: unbound',
        '  prd.publish: unbound',
        '  tasks.track: unbound',
        '  tasks.queue: unbound',
        '  tasks.item: unbound',
        '  tasks.comment: unbound',
        '  tasks.move: unbound',
        '  run.project: unbound',
        '  run.agent: unbound',
        '  notify.person: unbound',
        '  board.publish: unbound',
        '  errors.read: unbound',
      ].join('\n'),
    )
    const set = io()
    expect(await run(['config', 'set', 'approvals', 'spec'], set)).toBe(0)
    expect(set.stdout.join('\n')).toContain(
      `Changed\n  approvals  spec  (.wholeloop/config.json)\n${count - 1} settings keep`,
    )
    const json = io()
    expect(await run(['config', 'show', '--json'], json)).toBe(0)
    expect(JSON.parse(json.stdout.join('')).settings).toEqual([
      { key: 'approvals', value: 'spec', source: 'file' },
      { key: 'branch', value: '{type}/{issue}-{slug}', source: 'default' },
      { key: 'verify', value: 'standard', source: 'default' },
      { key: 'limit', value: 3, source: 'default' },
      { key: 'research-budget', value: 30000, source: 'default' },
      { key: 'research-sources', value: '', source: 'default' },
      { key: 'plan-budget', value: 10000, source: 'default' },
      { key: 'prd-budget', value: 25000, source: 'default' },
      { key: 'goal-readings', value: 3, source: 'default' },
      { key: 'goal-patience', value: 2, source: 'default' },
      { key: 'goal-files', value: 'none', source: 'default' },
      { key: 'chain', value: 'on', source: 'default' },
      { key: 'checkpoints', value: 'none', source: 'default' },
      { key: 'site', value: '', source: 'default' },
      { key: 'preview-header', value: 'none', source: 'default' },
      { key: 'run-client', value: '', source: 'default' },
      { key: 'run-model', value: '', source: 'default' },
      { key: 'plan-client', value: '', source: 'default' },
      { key: 'plan-model', value: '', source: 'default' },
      { key: 'build-client', value: '', source: 'default' },
      { key: 'build-model', value: '', source: 'default' },
      { key: 'build-easy-client', value: '', source: 'default' },
      { key: 'build-easy-model', value: '', source: 'default' },
      { key: 'build-hard-client', value: '', source: 'default' },
      { key: 'build-hard-model', value: '', source: 'default' },
      { key: 'escalate', value: 'on', source: 'default' },
      { key: 'guides', value: '', source: 'default' },
      { key: 'run-review', value: 'off', source: 'default' },
      { key: 'flow', value: 'light', source: 'default' },
      { key: 'qa', value: 'off', source: 'default' },
      { key: 'qa-rounds', value: 4, source: 'default' },
      { key: 'qa-client', value: '', source: 'default' },
      { key: 'qa-model', value: '', source: 'default' },
      { key: 'qa-tests-client', value: '', source: 'default' },
      { key: 'qa-tests-model', value: '', source: 'default' },
      { key: 'qa-refute-client', value: '', source: 'default' },
      { key: 'qa-refute-model', value: '', source: 'default' },
      { key: 'qa-readers', value: 3, source: 'default' },
      { key: 'reader-fallback', value: '', source: 'default' },
      { key: 'review-client', value: '', source: 'default' },
      { key: 'review-model', value: '', source: 'default' },
      { key: 'review-angles', value: 'correctness,security,guidelines,tests', source: 'default' },
      { key: 'review-parallel', value: 4, source: 'default' },
      { key: 'review-minimum', value: 'none', source: 'default' },
      { key: 'review-rounds', value: 3, source: 'default' },
      { key: 'reserved-rounds', value: 2, source: 'default' },
      { key: 'reserve-client', value: '', source: 'default' },
      { key: 'reserve-model', value: '', source: 'default' },
      { key: 'reserved-limit', value: 3, source: 'default' },
      { key: 'reserved-for', value: 'easy,normal,hard', source: 'default' },
      { key: 'plan-angles', value: 'criteria,scope,facts', source: 'default' },
      { key: 'plan-minimum', value: 'none', source: 'default' },
      { key: 'plan-rounds', value: 2, source: 'default' },
      { key: 'decision-against', value: 'off', source: 'default' },
      { key: 'against-client', value: '', source: 'default' },
      { key: 'against-model', value: '', source: 'default' },
      { key: 'review-refute-client', value: '', source: 'default' },
      { key: 'review-refute-model', value: '', source: 'default' },
      { key: 'verify-research', value: 'off', source: 'default' },
      { key: 'research-angles', value: 'off', source: 'default' },
      { key: 'research-parallel', value: 6, source: 'default' },
      { key: 'research-required', value: '', source: 'default' },
      { key: 'research-client', value: '', source: 'default' },
      { key: 'research-model', value: '', source: 'default' },
      { key: 'worktrees', value: 'on', source: 'default' },
      { key: 'workspace', value: 'user', source: 'default' },
      { key: 'spec-template', value: 'built-in', source: 'default' },
      { key: 'prd-template', value: 'built-in', source: 'default' },
      { key: 'pr-template', value: 'detect', source: 'default' },
      { key: 'issue-template', value: 'built-in', source: 'default' },
      { key: 'signal-template', value: 'built-in', source: 'default' },
      { key: 'attribution', value: 'drop', source: 'default' },
      { key: 'signals-action', value: 'list', source: 'default' },
      { key: 'signals-details', value: 'off', source: 'default' },
      { key: 'signals-interval', value: 15, source: 'default' },
      { key: 'queue-order', value: 'source', source: 'default' },
      { key: 'queue-priorities', value: 'urgent,high,normal,low', source: 'default' },
      { key: 'queue-incomplete', value: 'ask', source: 'default' },
      { key: 'queue-states', value: 'none', source: 'default' },
      { key: 'queue-assigned', value: 'skip', source: 'default' },
      { key: 'queue-authors', value: 'writers', source: 'default' },
      { key: 'queue-signals', value: 'after', source: 'default' },
      { key: 'queue-goals', value: 'after', source: 'default' },
      { key: 'factory-interval', value: 5, source: 'default' },
      { key: 'factory-parallel', value: 1, source: 'default' },
      { key: 'factory-restarts', value: 5, source: 'default' },
      { key: 'factory-pause-after', value: 3, source: 'default' },
      { key: 'factory-fallback', value: '', source: 'default' },
      { key: 'merge-method', value: 'detect', source: 'default' },
      { key: 'merge-wait', value: 60, source: 'default' },
      { key: 'merge-watch', value: 60, source: 'default' },
      { key: 'expose-wait', value: 24, source: 'default' },
      { key: 'expose-interval', value: 15, source: 'default' },
      { key: 'policy-person', value: 'none', source: 'default' },
      { key: 'policy-rehearsal', value: 'offer', source: 'default' },
      { key: 'proof-folder', value: 'none', source: 'default' },
      { key: 'notify-about', value: 'parked,policy,paused,goal', source: 'default' },
      { key: 'notify-before', value: 24, source: 'default' },
      { key: 'notify-quiet', value: 'none', source: 'default' },
      { key: 'notify-summary', value: 'day', source: 'default' },
      { key: 'terminal', value: 'rich', source: 'default' },
      { key: 'agent-programs', value: 'none', source: 'default' },
      { key: 'setup', value: 'detect', source: 'default' },
      { key: 'format', value: 'detect', source: 'default' },
      { key: 'worktree-links', value: 'none', source: 'default' },
      { key: 'turn-silence', value: 'auto', source: 'default' },
      { key: 'turn-env', value: 'none', source: 'default' },
      { key: 'check-files', value: 'none', source: 'default' },
      { key: 'rewritten-files', value: 'none', source: 'default' },
      {
        key: 'test-paths',
        value: DEFAULT_TEST_PATHS,
        source: 'default',
      },
      { key: 'test-report', value: 'none', source: 'default' },
      { key: 'test-format', value: 'detect', source: 'default' },
      { key: 'host', value: 'github', source: 'default' },
      { key: 'app-start', value: '', source: 'default' },
      { key: 'app-ready', value: '/', source: 'default' },
      { key: 'app-timeout', value: 60, source: 'default' },
      { key: 'test-sensitivity', value: 'required', source: 'default' },
    ])
    expect(JSON.parse(readFileSync(join(dir, '.wholeloop', 'config.json'), 'utf8'))).toEqual({
      approvals: 'spec',
    })
  })

  it('refuses an invalid value and explains only that setting', async () => {
    const out = repo().io()
    expect(await run(['config', 'set', 'approvals', 'always'], out)).toBe(3)
    const [problem, next] = out.stderr.join('').split('\n')
    expect(problem).toBe('approvals must be one of spec-and-result, spec, none.')
    expect(next).toBe(
      'Next: run it as wl config set approvals <value> [--user | --shared] [--json], where approvals is one of spec-and-result, spec, none',
    )
  })

  it('refuses a branch pattern git would reject', async () => {
    const out = repo().io()
    expect(await run(['config', 'set', 'branch', '{type}..{slug}'], out)).toBe(3)
    expect(out.stderr.join('')).toContain('which git does not accept as a branch name')
  })
})

/** A repository whose settings are committed, with an approved spec ready to build. */
async function approved(settings: Record<string, unknown>) {
  const repo = tempRepo({
    'package.json': JSON.stringify({ name: 'fixture', scripts: { test: 'node --test' } }),
    'titles.js': 'module.exports = (value) => value.trim()\n',
    'titles.test.js': titleTests(),
  })
  mkdirSync(join(repo, '.wholeloop'))
  // These tests read the build's settings on the person's checkout, as before worktrees (#157).
  writeFileSync(
    join(repo, '.wholeloop', 'config.json'),
    JSON.stringify({
      worktrees: 'off',
      checks: [{ name: 'test', command: 'node titles.test.js' }],
      ...settings,
    }),
  )
  sh(repo, 'git', ['add', '-A'])
  sh(repo, 'git', ['commit', '-qm', 'settings'])
  const remote = join(tempDir('wl-remote-'), 'origin.git')
  mkdirSync(remote)
  sh(remote, 'git', ['init', '--quiet', '--bare', '--initial-branch=main'])
  sh(repo, 'git', ['remote', 'add', 'origin', remote])
  const store = tempDir()
  const gh = fakeGh()
  const io = (extra: NodeJS.ProcessEnv = {}) =>
    memoryIo(repo, {
      ...process.env,
      WHOLELOOP_HOME: store,
      PATH: `${gh.bin}${delimiter}${process.env.PATH}`,
      ...extra,
    })
  await run(['plan', 'start', SLUG, '--type', 'fix', 'Collapse spaces in titles'], io())
  writeFileSync(specPath(repo, SLUG), SPEC)
  expect(await run(['plan', 'approve', SLUG], io())).toBe(0)
  return { repo, gh, io, state: () => findRun(store, repo, SLUG) }
}

const commitBuild = async ({ repo, io }: Awaited<ReturnType<typeof approved>>) => {
  writeFileSync(
    join(repo, 'titles.test.js'),
    titleTests("test('collapses spaces', () => assert.equal(title('a  b'), 'a b'))"),
  )
  writeFileSync(
    join(repo, 'titles.js'),
    "module.exports = (value) => value.trim().replace(/ +/g, ' ')\n",
  )
  expect(await run(['check', '--for', SLUG], io())).toBe(0)
  expect(
    await run(['build', 'commit', SLUG, '--message', 'fix(titles): collapse spaces'], io()),
  ).toBe(0)
}

describe('the settings in a build', () => {
  it('takes the attempt limit from the file, unless --limit says otherwise', async () => {
    const context = await approved({ limit: 5 })
    const out = context.io()
    expect(await run(['build', 'start', SLUG], out)).toBe(0)
    expect(out.stdout.join('\n')).toContain('Attempts: 0 of 5 used.')
    expect(await run(['build', 'start', SLUG, '--limit', '2'], context.io())).toBe(0)
    expect(context.state()?.limit).toBe(2)
  })

  it('records the approvals level, shows it in status and states it in the pull request', async () => {
    const context = await approved({ approvals: 'spec' })
    const start = context.io()
    expect(await run(['build', 'start', SLUG], start)).toBe(0)
    expect(start.stdout.join('\n')).toContain('Approvals: spec')
    expect(context.state()?.approvals).toBe('spec')
    await commitBuild(context)
    const status = context.io()
    await run(['status'], status)
    expect(status.stdout.join('\n')).toContain('(approvals: spec)')
    expect(await run(['pr', SLUG], context.io())).toBe(0)
    expect(readFileSync(join(context.gh.bin, 'body.md'), 'utf8')).toContain(
      "**Approvals:** The person approved the spec. The result was committed without a separate approval, as this repository's approvals setting (spec) allows, once the checks and every automatic criterion passed.",
    )
  })

  it('records the verify level, prints it at start and states it in the pull request', async () => {
    const context = await approved({ verify: 'criteria' })
    const start = context.io()
    expect(await run(['build', 'start', SLUG], start)).toBe(0)
    expect(start.stdout.join('\n')).toContain('Approvals: spec-and-result\nVerify: criteria')
    expect(context.state()?.verify).toBe('criteria')
    await commitBuild(context)
    expect(await run(['pr', SLUG], context.io())).toBe(0)
    expect(readFileSync(join(context.gh.bin, 'body.md'), 'utf8')).toContain(
      '**Verify:** criteria: the agent relied on what wl recorded and left the rest to the reviewer.',
    )
  })

  it('keeps the pull request a draft under none, and refuses --ready', async () => {
    const context = await approved({ approvals: 'none' })
    expect(await run(['build', 'start', SLUG], context.io())).toBe(0)
    await commitBuild(context)
    const ready = context.io()
    expect(await run(['pr', SLUG, '--ready'], ready)).toBe(3)
    expect(ready.stderr.join('')).toBe(
      "This repository's approvals setting is none, so the pull request stays a draft until a person reviews it.\nNext: ask the person to review the draft pull request and mark it ready themselves.",
    )
    const draft = context.io()
    expect(await run(['pr', SLUG], draft)).toBe(0)
    expect(draft.stdout.join('')).toBe(
      'Opened a draft pull request: https://github.com/example/fixture/pull/7',
    )
  })

  it('tells the agent to approve its own spec under none', async () => {
    const repo = tempRepo({ 'package.json': JSON.stringify({ scripts: { test: 'node --test' } }) })
    mkdirSync(join(repo, '.wholeloop'))
    writeFileSync(join(repo, '.wholeloop', 'config.json'), JSON.stringify({ approvals: 'none' }))
    const out = memoryIo(repo, { WHOLELOOP_HOME: tempDir() })
    expect(await run(['plan', 'start', 'tidy-titles', 'Tidy titles'], out)).toBe(0)
    expect(out.stdout.slice(-1)[0]?.split('\n').slice(-3)).toEqual([
      'Approvals: none',
      'Budget: 10.0k output tokens; check with wl plan check tidy-titles',
      'Next: write the spec at that path, then run wl plan approve tidy-titles yourself',
    ])
  })
})

it('sets personal client and model defaults without writing repository settings', async () => {
  const root = tempRepo()
  const store = tempDir()
  const io = () => memoryIo(root, { WHOLELOOP_HOME: store })
  expect(await run(['config', 'set', 'run-client', 'opencode', '--user'], io())).toBe(0)
  expect(await run(['config', 'set', 'run-model', 'fixture/local', '--user'], io())).toBe(0)
  expect(existsSync(join(root, '.wholeloop', 'config.json'))).toBe(false)
  const result = io()
  expect(await run(['config', 'show', '--json'], result)).toBe(0)
  expect(JSON.parse(result.stdout.join('')).settings).toEqual(
    expect.arrayContaining([
      { key: 'run-client', value: 'opencode', source: 'file', sourceFile: 'per-user config.json' },
      {
        key: 'run-model',
        value: 'fixture/local',
        source: 'file',
        sourceFile: 'per-user config.json',
      },
    ]),
  )
})
