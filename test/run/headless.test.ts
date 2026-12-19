// Temporary repositories and a native fixture verify the controller through its ordinary commands.
import { chmodSync, copyFileSync, readFileSync, writeFileSync } from 'node:fs'
import { delimiter, join, resolve } from 'node:path'
import { expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { findRun } from '../../src/state/runs.js'
import { readRun } from '../../src/state/store.js'
import { fakeGh, SPEC, titleTests } from '../helpers/flow.js'
import { isolatedClientEnv, memoryIo } from '../helpers/io.js'
import { run as git, tempDir, tempRepo } from '../helpers/temp.js'

const slug = 'trim-task-titles'
const idea = ['run', '--idea', 'Trim task titles', '--type', 'fix']
const cli = resolve('dist/wl.mjs')

function fixture(approvals = 'spec') {
  const root = tempRepo({
    'package.json': '{"scripts":{"test":"node --test"}}',
    '.wholeloop/config.json': JSON.stringify({
      approvals,
      'run-client': 'opencode',
      'run-model': 'fixture/local',
    }),
    'titles.js': 'module.exports = (value) => value.trim()\n',
    'titles.test.js': titleTests(),
  })
  const remote = tempDir()
  git(remote, 'git', ['init', '--quiet', '--bare', '--initial-branch=main'])
  git(root, 'git', ['remote', 'add', 'origin', remote])
  git(root, 'git', ['push', '--quiet', '-u', 'origin', 'main'])
  const store = tempDir()
  const gh = fakeGh()
  const dir = tempDir()
  const bin = join(dir, 'opencode')
  const wl = join(dir, 'wl')
  const log = join(dir, 'turns.jsonl')
  writeFileSync(join(dir, 'ps'), '#!/bin/sh\nprintf "1 login\\n"\n', { mode: 0o755 })
  copyFileSync('test/fixtures/run/opencode.mjs', bin)
  chmodSync(bin, 0o755)
  writeFileSync(
    wl,
    `#!/usr/bin/env node
process.exitCode = require('node:child_process').spawnSync(process.execPath, [${JSON.stringify(cli)}, ...process.argv.slice(2)], {stdio:'inherit'}).status ?? 4
`,
    { mode: 0o755 },
  )
  const invoke = async (args: string[], extra: NodeJS.ProcessEnv = {}) => {
    const env = isolatedClientEnv()
    const io = memoryIo(root, {
      ...env,
      WHOLELOOP_HOME: store,
      PATH: [dir, gh.bin, env.PATH].join(delimiter),
      OPENCODE_DB: join(dir, 'records.db'),
      WL_TEST_RUN_LOG: log,
      WL_TEST_RUN_SPEC: SPEC,
      ...extra,
    })
    const code = await run([...args, '--json'], io)
    const result = JSON.parse(io.stdout.join(''))
    return { code, result, err: io.stderr.join('\n') }
  }
  return { root, remote, store, log, gh, invoke }
}

it('requires a grant, stops for a spec reply and reaches the configured draft from recorded steps', async () => {
  const f = fixture('spec-and-result')
  expect(await f.invoke(idea)).toMatchObject({
    code: 3,
    result: { message: expect.stringContaining('no policy') },
  })
  expect(
    (await f.invoke(['policy', 'grant', '--until', 'draft', '--preset', 'overnight'])).code,
  ).toBe(0)
  const planned = await f.invoke(idea)
  expect(planned).toMatchObject({
    code: 3,
    result: {
      client: 'opencode',
      model: 'fixture/local',
      endpoint: 'none',
      stop: { reason: 'person' },
    },
  })
  const name = planned.result.slug
  // A skill reads its references from where it is installed, outside the plan's checkout,
  // and the plan reads the repository in its own checkout rather than the main one.
  const turn = JSON.parse(readFileSync(f.log, 'utf8').split('\n')[0] ?? '{}')
  expect(turn.prompt).toContain('The repository is checked out in the current directory')
  const config = isolatedClientEnv().OPENCODE_CONFIG_DIR ?? ''
  expect(JSON.parse(turn.config).permissions).toEqual(
    expect.arrayContaining([
      {
        action: 'external_directory',
        resource: join(config, 'skills', '*'),
        effect: 'allow',
      },
    ]),
  )
  const reply = ['run', name, '--reply', 'I approve the spec as written.']
  expect(await f.invoke(reply, { OPENCODE_SESSION_ID: 'fixture-parent' })).toMatchObject({
    code: 3,
    result: { message: expect.stringContaining('your own terminal') },
  })
  expect(await f.invoke(['run', name])).toMatchObject({
    code: 3,
    result: { stop: { reason: 'person' } },
  })
  const built = await f.invoke(reply)
  expect(built, JSON.stringify(built.result)).toMatchObject({
    code: 3,
    result: { stop: { reason: 'person', step: 'build' } },
  })
  const finished = await f.invoke(['run', name, '--reply', 'I approve the checked result.'])
  expect(finished, JSON.stringify(finished.result)).toMatchObject({
    code: 0,
    result: {
      endpoint: 'draft',
      stop: { reason: 'endpoint' },
      pullRequest: expect.stringContaining('fixture'),
      turns: [
        { step: 'plan', tokens: 4, inputTokens: 5, recorded: ['plan.checked'] },
        { step: 'plan', tokens: 4, recorded: ['plan.approved'] },
        { step: 'build', tokens: 4, recorded: expect.arrayContaining(['check.recorded']) },
        { step: 'build', tokens: 4, recorded: ['build.committed'] },
        { step: 'pull request', tokens: 4, recorded: expect.arrayContaining(['pr.opened']) },
      ],
    },
  })
  // A headless build may run only wl calls: the criteria run through wl check --for.
  const buildTurn = readFileSync(f.log, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line))
    .find((logged) => String(logged.prompt).includes('Complete this build only'))
  expect(buildTurn?.prompt).toContain(
    `Only wl commands run in this step: wl check --for ${name} runs the checks and every criterion command, so do not run them yourself.`,
  )
  const state = findRun(f.store, f.root, name)
  expect(state?.worktree).toBeTruthy()
  expect(readRun(f.store, state?.id ?? '')).toContainEqual(
    expect.objectContaining({ type: 'plan.approved', heard: 'yes', by: 'person' }),
  )
  expect(readRun(f.store, state?.id ?? '')).toContainEqual(
    expect.objectContaining({ type: 'build.committed', heard: 'yes' }),
  )
  expect(git(f.root, 'git', ['status', '--porcelain', '--untracked-files=no'])).toBe('')
  expect(git(f.remote, 'git', ['rev-parse', 'main'])).toBe(
    git(f.root, 'git', ['rev-parse', 'main']),
  )
})

it.each([
  ['refusal', 'refused', 'outside the recorded headless step'],
  ['permission', 'refused', 'client refused git status'],
  ['client', 'client', 'Client unavailable'],
  ['idle', 'person', 'without the required recorded progress'],
  ['timeout', 'timeout', 'client timed out'],
])(
  'stops after one %s turn with a recorded report and next step',
  async (mode, reason, message) => {
    const f = fixture()
    await f.invoke([
      'policy',
      'grant',
      '--until',
      'planned',
      '--hours',
      mode === 'timeout' ? String(2 / 3600) : '0.01',
    ])
    const result = await f.invoke(idea, { WL_TEST_RUN_MODE: mode })
    expect(result, JSON.stringify(result.result)).toMatchObject({
      code: 3,
      result: {
        stop: { reason, message: expect.stringContaining(message), next: expect.any(String) },
      },
    })
    expect(readFileSync(f.log, 'utf8').trim().split('\n')).toHaveLength(1)
    expect(findRun(f.store, f.root, result.result.slug)?.headless?.stop).toEqual(result.result.stop)
    if (mode === 'timeout') {
      expect(result.result.stop.message).toContain(
        'The run reached its 2s time limit: client timed out.',
      )
      expect(result.result.stop.message).toContain('- plan: 1 turn(s), unknown output tokens,')
      expect(result.result.stop.next).toContain('wl policy grant')
    }
  },
)

it('starts a new client session when a run resumes after a refusal', async () => {
  const f = fixture()
  await f.invoke(['policy', 'grant', '--until', 'planned', '--hours', '0.01'])
  const stopped = await f.invoke(idea, { WL_TEST_RUN_MODE: 'refusal' })
  expect(stopped.result.stop).toMatchObject({ reason: 'refused' })
  const resumed = await f.invoke(['run', stopped.result.slug])
  expect(resumed.result.turns).toHaveLength(2)
  const turns = readFileSync(f.log, 'utf8')
    .trim()
    .split('\n')
    .filter((line) => line.startsWith('{'))
    .map((line) => JSON.parse(line))
  expect(turns.length).toBeGreaterThan(1)
  // The resumed session remembered the refusal and tried the same read through the shell.
  expect(turns[1].argv).not.toContain('--session')
})

it('reports token limit use by step and refusal, with both next steps', async () => {
  const f = fixture('spec')
  await f.invoke(['policy', 'grant', '--until', 'draft', '--tokens', '16,100', '--hours', '0.01'])
  const stopped = await f.invoke(idea, { WL_TEST_RUN_MODE: 'refusal' })
  expect(stopped.result.turns[0]).toMatchObject({ refused: true, tokens: 4 })
  await f.invoke(['run', stopped.result.slug])
  const resumed = await f.invoke([
    'run',
    stopped.result.slug,
    '--reply',
    'I approve the spec as written.',
  ])
  const turns = resumed.result.turns
  expect(turns.map((turn: { step: string }) => turn.step)).toEqual([
    'plan',
    'plan',
    'plan',
    'build',
  ])
  const planSeconds = turns[0].seconds + turns[1].seconds + turns[2].seconds
  const total = planSeconds + turns[3].seconds
  expect(resumed.result.stop).toEqual({
    reason: 'limit',
    message: `The run reached its 16 output token limit.\nPolicy usage: run 16 output tokens, ${total}s; day 16 output tokens, ${total}s.\nRecorded turns:\n- plan: 3 turn(s), 12 output tokens, ${planSeconds}s; refused: 1 turn(s), 4 output tokens, ${turns[0].seconds}s.\n- build: 1 turn(s), 4 output tokens, ${turns[3].seconds}s; refused: 0 turn(s), 0 output tokens, 0s.\n- pull request: 0 turn(s), 0 output tokens, 0s; refused: 0 turn(s), 0 output tokens, 0s.`,
    next: `Raise the limit from your terminal with wl policy grant, then resume. Or open the committed build from your terminal with wl pr ${stopped.result.slug}.`,
  })
})

it('counts prior runs even when they stopped without a delegated decision', async () => {
  const f = fixture()
  await f.invoke(['policy', 'grant', '--until', 'planned', '--runs', '1'])
  await f.invoke(idea)
  const next = await f.invoke(['run', '--idea', slug, '--type', 'fix'])
  expect(next).toMatchObject({ code: 3, result: { message: 'The daily run limit is 1.' } })
})

it.each(['compound', 'compound-once'])(
  'corrects %s once without widening permissions',
  async (mode) => {
    const f = fixture()
    await f.invoke(['policy', 'grant', '--until', 'planned', '--hours', '0.01'])
    const result = await f.invoke(idea, { WL_TEST_RUN_MODE: mode })
    expect(result.result.turns, JSON.stringify(result.result)).toHaveLength(2)
    const turns = readFileSync(f.log, 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
    expect(turns[1].prompt).toContain('Run each wl command on its own.')
    expect(turns[1].argv).not.toContain('--session')
    expect(turns[1].config).toBe(turns[0].config)
    expect(result.result.stop.message).toContain(
      mode === 'compound' ? 'second compound wl command' : 'approval',
    )
  },
)
