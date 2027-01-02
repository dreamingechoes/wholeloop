// Temporary repositories and a native fixture verify the controller through its ordinary commands.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { findRun } from '../../src/state/runs.js'
import { readRun } from '../../src/state/store.js'
import { isolatedClientEnv } from '../helpers/io.js'
import { run as git } from '../helpers/temp.js'

import { fixture, idea } from './headless-fixture.js'

it('requires a grant, stops for a spec reply and reaches the configured draft from recorded steps', async () => {
  const f = await fixture('spec-and-result')
  expect(await f.invoke(idea)).toMatchObject({
    code: 3,
    result: { message: expect.stringContaining('no policy') },
  })
  expect(
    (
      await f.invoke([
        'policy',
        'grant',
        '--without-walls',
        '--until',
        'draft',
        '--preset',
        'overnight',
      ])
    ).code,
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
        { step: 'pull request', tokens: 0, recorded: expect.arrayContaining(['pr.opened']) },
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
