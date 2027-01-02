// Real installed files and native fixture permissions exercise the plan turn's external reads.
import {
  copyFileSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  symlinkSync,
} from 'node:fs'
import { delimiter, join } from 'node:path'
import { expect, it } from 'vitest'
import { BUNDLED_ADAPTERS } from '../../adapters/index.js'
import { writeExecutable } from '../../measure/smoke/executable.js'
import { loadRun } from '../../src/build/context.js'
import { run } from '../../src/cli/run.js'
import type { PickedGuide } from '../../src/guides/give.js'
import { activePolicy } from '../../src/policy/policy.js'
import { takeTurn } from '../../src/run/turn.js'
import { openPlanWorktree } from '../../src/run/workspace.js'
import { isolatedClientEnv, memoryIo } from '../helpers/io.js'
import { tempDir, tempRepo } from '../helpers/temp.js'

it.each(Object.values(BUNDLED_ADAPTERS))(
  'reads the installed plan guides in a $id headless turn',
  async (adapter) => {
    const root = tempRepo({ 'package.json': '{"scripts":{"test":"node --test"}}' })
    const store = tempDir()
    const bin = tempDir()
    writeExecutable(join(bin, adapter.id), readFileSync('test/fixtures/run/skill-read.mjs', 'utf8'))
    writeExecutable(join(bin, 'ps'), '#!/bin/sh\nprintf "1 login\\n"\n')
    const env = isolatedClientEnv()
    const io = memoryIo(root, {
      ...env,
      WHOLELOOP_HOME: store,
      PATH: [bin, env.PATH].join(delimiter),
    })
    const context = { home: io.env.HOME ?? '', env: io.env, root, cwd: root }
    const slug = 'read-guide'
    for (const scope of ['user', 'project'] as const)
      expect(await run(['install', adapter.id, '--scope', scope], io), io.stderr.join('\n')).toBe(0)

    // The client canonicalises a symlinked user skill, and a project installation lives in main.
    const userSkill = join(adapter.skillsDir('user', context), 'wl-plan')
    const realSkill = join(tempDir(), 'wl-plan')
    renameSync(userSkill, realSkill)
    symlinkSync(realSkill, userSkill, 'dir')
    const guides = [userSkill, join(adapter.skillsDir('project', context), 'wl-plan')].map((dir) =>
      join(dir, 'references', 'app-criteria.md'),
    )
    for (const dir of adapter.extraSkillDirs?.(context) ?? []) {
      const references = join(dir, 'wl-plan', 'references')
      mkdirSync(references, { recursive: true })
      const file = join(references, 'app-criteria.md')
      copyFileSync(guides[0] ?? '', file)
      guides.push(file)
    }
    const log = join(bin, 'reads.json')
    io.env.WHOLELOOP_TEST_GUIDES = JSON.stringify(guides)
    io.env.WHOLELOOP_TEST_READS = log
    expect(await run(['plan', 'start', slug, 'Read the guide'], io), io.stderr.join('\n')).toBe(0)
    expect(
      await run(['policy', 'grant', '--without-walls', '--until', 'planned'], io),
      io.stderr.join('\n'),
    ).toBe(0)
    const plan = loadRun(io, slug, 'plan')
    const work = openPlanWorktree(plan)
    // The guide of its model is one more file, in the checkout of the turn.
    const text = 'A line that is checked by test.'
    const reader = { client: adapter.id, model: 'fixture/local' }
    const guide: PickedGuide = {
      ...{ step: 'plan', name: 'ours', source: 'repository', text, hash: 'fixture', reader },
    }
    const given = join(realpathSync(work), '.wholeloop', 'work', slug, 'guide.md')
    io.env.WHOLELOOP_TEST_GUIDES = JSON.stringify([...guides, given])
    const result = await takeTurn(
      {
        adapter,
        reserved: { tokens: 1000, seconds: 20 },
        seconds: 30,
        step: 'plan',
        policy: activePolicy(store, root),
        guide,
        context: { ...loadRun(io, slug, 'plan'), work },
      },
      io,
    )
    expect(result.error).toBeUndefined()
    expect(result.denied).toBeUndefined()
    expect(JSON.parse(readFileSync(log, 'utf8'))).toEqual([
      ...guides.map((path) => realpathSync(path)),
      given,
    ])
  },
)
