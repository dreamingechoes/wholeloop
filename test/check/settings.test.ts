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
      'Unknown setting colour. The settings are approvals, branch, verify, limit, research-budget, research-sources, plan-budget, prd-budget, goal-readings, goal-patience, goal-files, chain, checkpoints, site, preview-header, run-client, run-model, plan-client, plan-model, build-client, build-model, build-easy-client, build-easy-model, build-hard-client, build-hard-model, escalate, guides, run-review, review-client, review-model, review-angles, review-parallel, review-minimum, review-rounds, reserved-rounds, reserve-client, reserve-model, reserved-limit, reserved-for, plan-angles, plan-minimum, plan-rounds, decision-against, against-client, against-model, review-refute-client, review-refute-model, verify-research, research-angles, research-parallel, research-required, research-client, research-model, worktrees, workspace, spec-template, prd-template, pr-template, issue-template, signal-template, attribution, signals-action, signals-details, signals-interval, queue-order, queue-priorities, queue-incomplete, queue-states, queue-assigned, queue-authors, queue-signals, queue-goals, factory-interval, factory-parallel, factory-restarts, factory-pause-after, factory-fallback, merge-method, merge-wait, merge-watch, expose-wait, expose-interval, policy-person, policy-rehearsal, proof-folder, notify-about, notify-before, notify-quiet, notify-summary, terminal, agent-programs, setup, format, worktree-links, turn-env, check-files, rewritten-files, test-paths, test-report, test-format, host, app-start, app-ready, app-timeout, test-sensitivity.',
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

  it('refuses an invalid value with every valid one in the next step', async () => {
    const out = repo().io()
    expect(await run(['config', 'set', 'approvals', 'always'], out)).toBe(3)
    const [problem, next] = out.stderr.join('').split('\n')
    expect(problem).toBe('approvals must be one of spec-and-result, spec, none.')
    expect(next).toBe(
      'Next: run it as wl config set <approvals|branch|verify|limit|research-budget|research-sources|plan-budget|prd-budget|goal-readings|goal-patience|goal-files|chain|checkpoints|site|preview-header|run-client|run-model|plan-client|plan-model|build-client|build-model|build-easy-client|build-easy-model|build-hard-client|build-hard-model|escalate|guides|run-review|review-client|review-model|review-angles|review-parallel|review-minimum|review-rounds|reserved-rounds|reserve-client|reserve-model|reserved-limit|reserved-for|plan-angles|plan-minimum|plan-rounds|decision-against|against-client|against-model|review-refute-client|review-refute-model|verify-research|research-angles|research-parallel|research-required|research-client|research-model|worktrees|workspace|spec-template|prd-template|pr-template|issue-template|signal-template|attribution|signals-action|signals-details|signals-interval|queue-order|queue-priorities|queue-incomplete|queue-states|queue-assigned|queue-authors|queue-signals|queue-goals|factory-interval|factory-parallel|factory-restarts|factory-pause-after|factory-fallback|merge-method|merge-wait|merge-watch|expose-wait|expose-interval|policy-person|policy-rehearsal|proof-folder|notify-about|notify-before|notify-quiet|notify-summary|terminal|agent-programs|setup|format|worktree-links|turn-env|check-files|rewritten-files|test-paths|test-report|test-format|host|app-start|app-ready|app-timeout|test-sensitivity> <value> [--user | --shared] [--json], where approvals is one of spec-and-result, spec, none; branch is a pattern with {slug}, and optionally {type} and {issue}; verify is one of criteria, standard, thorough; limit is a whole number of attempts, 1 or more; research-budget is the output tokens a researched brief may spend, such as 30000 or 30k; research-sources is the sources that a research uses, separated by commas, such as repository,decisions; plan-budget is the output tokens a plan may spend, questions included, such as 10000 or 10k; prd-budget is the output tokens a PRD may spend, such as 25000 or 25k; goal-readings is how many times a goal reads its number in the same commit, 1 or more; the middle one counts; goal-patience is how many attempts in a row without a gain end a goal, 1 or more; goal-files is none, or the files that decide what a goal measures and its command does not name, as comma-separated paths or patterns; chain is one of on, off; checkpoints is the post-release observation days, such as D+7, D+30, or none; site is the production HTTP or HTTPS origin for rehearsing Success checks; preview-header is none, or "<Header-Name>:<ENV_VAR>": a header rehearsals send to a protected preview, its value read from that variable; run-client is the installed client to use for headless runs; run-model is the model to use for headless runs; plan-client is the installed client to use for the plan step of headless runs; plan-model is the model to use for the plan step of headless runs; build-client is the installed client to use for the build step of headless runs; build-model is the model to use for the build step of headless runs; build-easy-client is the installed client to use for headless builds of easy tasks; build-easy-model is the model to use for headless builds of easy tasks; build-hard-client is the installed client to use for headless builds of hard tasks; build-hard-model is the model to use for headless builds of hard tasks; escalate is on or off: whether a headless build that fails twice goes on with the model of the next level; guides is the guide that each model reads, such as "local/*=short-own,*=payments" (wl guides); run-review is on, off or angles: whether another model reviews a headless build before its pull request, in one reading or from several angles; review-client is the installed client to use for reviews and the check of briefs; review-model is the model to use for reviews and the check of briefs; review-angles is the questions of a review from several angles, separated by commas, from correctness, security, guidelines, tests, performance, simplicity and your own (wl review angles); review-parallel is how many angles of a review work at the same time, 1 to 8; review-minimum is the score that every angle has to reach before a build is committed, 1 to 10, or none; review-rounds is how many times a build with a minimum is reviewed before it stops for the person; reserved-rounds is how many times a reserved check sends a change back before the build stops for the person; reserve-client is the installed client to use for writing the checks that a builder does not see; reserve-model is the model to use for writing the checks that a builder does not see; reserved-limit is how many reserved checks a model writes for a change at most, 1 to 10; reserved-for is the difficulties of a task that get reserved checks from a model, separated by commas, from easy, normal, hard; plan-angles is the questions of the review of a plan, separated by commas, from criteria, scope, facts and your own (wl review angles --plan); plan-minimum is the score that every angle has to reach before the spec of a change is approved, 1 to 10, or none; plan-rounds is how many times a spec with a minimum is reviewed before it stops for the person; decision-against is on or off: whether another reader writes the best case against a decision, before the person takes it on a framed problem or a released change; against-client is the installed client to use for the case against a decision; against-model is the model to use for the case against a decision; review-refute-client is the installed client to use for the second look at the findings of a review; review-refute-model is the model to use for the second look at the findings of a review; verify-research is on or off: whether a finished brief asks for a check of its sources by the reviewer; research-angles is on or off: whether a research asks each source with a reader of its own, at the same time; research-parallel is how many readers of a research work at the same time, 1 to 6; research-required is the sources without which a brief is not finished, separated by commas, such as usage,decisions; research-client is the installed client to use for the readers of a research; research-model is the model to use for the readers of a research; worktrees is one of on, off; workspace is user or repository: whether specs and build checkouts live in ~/.wholeloop/projects/ or in .wholeloop/; spec-template is built-in, or the path of the Markdown file that specs follow; prd-template is built-in, or the path of the Markdown file that PRDs follow; pr-template is detect, built-in, or the path of the Markdown file that pull requests follow; issue-template is built-in, or the path of the Markdown file that published issues follow; signal-template is built-in, or the path of the Markdown file that the tasks of signals follow; attribution is drop or keep: whether commits name the co-authors that the reason of a build adds; signals-action is what happens with a signal that deserves a task: list, propose, create; propose prepares it for you to send, and create sends it; signals-details is on or off: whether the task of a signal has its details, which can hold private data; signals-interval is the minutes between two readings of a source of signals by the factory; queue-order is what decides which queued task goes first: source for the order of the queue, or some of priority, position, oldest, separated by commas; queue-priorities is the names of the priorities in your tracker, the highest first, separated by commas; queue-incomplete is what happens with a queued task without acceptance criteria: skip, ask, propose; propose lets wl suggest them; queue-states is none, or what your board calls each state, as in review=In review, separated by commas; the states are queued, taken, waiting, review, done, returned; queue-assigned is skip or take: whether the factory leaves a queued task that has somebody assigned; queue-authors is whose tasks the factory starts with nobody there: writers, which are the accounts that can write to the repository, names of accounts separated by commas, or anyone; every layer counts, so nobody can take away what the repository asks for; queue-signals is when the factory starts the corrections of signals: after, before, urgent; urgent puts before the queue only what the rule signals.<source>.urgent chooses; queue-goals is after or before: whether the factory works for a granted goal after the queue or before it; factory-interval is the minutes between two looks of wl factory --watch at the queue, up to 1440; factory-parallel is how many tasks the factory works on at the same time, never more than the runs of the policy; factory-restarts is how many times in a row the factory service starts again after an error, before it gives up and tells you; factory-pause-after is how many tasks in a row can stop for the same cause before the factory takes nothing new and asks you, or off; factory-fallback is the clients that a new task uses while the one of your settings has no sign-in or reached its limit, in order and separated by commas, each one with its model after a colon if you want; merge-method is how a policy merges a pull request: detect, which asks the code host, or squash, merge, rebase; merge-wait is the minutes that the pipeline of the default branch can take after a merge of the policy, before you are told; merge-watch is the minutes that a merge of the policy is still looked at after the checks of the default branch passed, because a host can list another one later, or 0; expose-wait is the hours that each step of a rollout lasts at least when a policy takes them, which a grant keeps as they were; expose-interval is the minutes between two readings of a rollout that a policy follows; policy-person is none, or the decisions that stay with a person whatever a policy says, separated by commas, from merge, release, expose, learn; policy-rehearsal is offer or require: whether a grant that goes further than a draft first needs a good trial of it (wl policy rehearse); proof-folder is none, or the folder for the proof of each change that a policy finished: an absolute path, or one that starts with ~/; notify-about is what notify.person hears, separated by commas, from parked, policy, paused, review, empty, summary, goal, or none; notify-before is how many hours before its end you hear that the policy ends; notify-quiet is the hours in which nothing is sent, as in 22:00-08:00 in the time of this machine, or none. What waited comes after them in one message; notify-summary is day or week: how often the summary comes, when notify-about names it; terminal is rich or plain: whether your own terminal shows colour, progress and lines of its width; agent-programs is none, or the names of other programs whose commands are never yours, separated by commas, as ps shows them; the clients that wl knows are always among them; setup is detect, none, or the command that installs what the checks need in a new worktree; format is detect, none, or the command that formats the files before wl check --for runs the checks; worktree-links is none, or the ignored paths to link into a new worktree, separated by spaces; turn-env is none, or the names of the variables that a turn without you and its checks also receive, separated by commas; check-files is none, or the files that decide whether a change passes and that no command of a check names, as comma-separated paths or patterns; rewritten-files is none, or the files that a check writes differently each time, as comma-separated paths or patterns; a change in them does not run the checks again; test-paths is none, or comma-separated repository-relative test file glob patterns; test-report is none, or the files where the checks write a report in the JUnit format, separated by commas; they can be glob patterns; test-format is detect, or how a line of the checks says that a test passed or failed, as in passed=DONE {name} in {any};failed=BROKEN {name}; host is github or gitlab, overriding the origin remote; app-start is the command that serves the app on $PORT for app criteria; app-ready is what answers once the app is ready: paths, or loopback URLs for other services, separated by spaces; app-timeout is the seconds to wait for app-ready, 1 to 600; test-sensitivity is one of required, reported, off',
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
