// What a step is given, what it leaves in the record and what is refused before it begins (#583).
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ADAPTERS } from '../../adapters/index.js'
import { run } from '../../src/cli/run.js'
import type { RunEvent } from '../../src/state/events.js'
import { listRuns } from '../../src/state/runs.js'
import { readRun } from '../../src/state/store.js'
import { adapterFixture } from '../helpers/adapter-fixture.js'
import { SLUG, SPEC } from '../helpers/flow.js'
import { type Person, person, usedRepository } from '../helpers/own-folder.js'
import { run as sh } from '../helpers/temp.js'

const STANDARD = (step: string) => readFileSync(`guides/standard/${step}.md`, 'utf8').trimEnd()
const page = (text: string, base?: string) =>
  `---\nabout: For a test\n${base ? `extends: ${base}\n` : ''}---\n\n${text}\n`
const put = (root: string, name: string, text: string) => {
  const file = join(root, '.wholeloop', 'guides', name)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, text)
}
const commit = (repo: string) => {
  sh(repo, 'git', ['add', '-A'])
  sh(repo, 'git', ['commit', '-qm', 'docs: write the guides'])
}
const mine = (who: Person, name: string, text: string) => {
  const file = join(who.store, 'guides', name)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, text)
}
const given = (store: string) =>
  listRuns(store).flatMap(({ id }) =>
    readRun(store, id).filter(
      (event): event is Extract<RunEvent, { type: 'guide.given' }> => event.type === 'guide.given',
    ),
  )
const START = {
  plan: ['plan', 'start', SLUG, '--type', 'fix', 'Collapse spaces'],
  frame: ['frame', 'start', 'titles-look-odd', 'Titles look odd'],
  discover: ['discover', 'start', 'title-spaces', 'Where are titles trimmed?'],
}
type Step = keyof typeof START

describe.each(Object.values(ADAPTERS))('a session of $id', (adapter) => {
  it.each<[string, Step, string, (standard: string) => string]>([
    ['adds to the standard one', 'plan', page('Ours.', 'standard'), (all) => `${all}\n\nOurs.`],
    ['takes its place', 'plan', page('Ours.'), () => 'Ours.'],
    ['says nothing of the step', 'frame', page('Ours.'), (all) => all],
  ])('reads one file when its guide %s', async (_, step, text, expected) => {
    const f = adapterFixture(adapter)
    put(f.root, 'ours/plan.md', text)
    // The records of the client name the model that is answering.
    for (const args of [
      ['config', 'set', 'guides', `${adapter.id}:fixture/*=ours`],
      ['config', 'set', 'approvals', 'spec'],
    ])
      expect(await run(args, f.io())).toBe(0)
    const io = f.io()
    expect(await run([...START[step], '--json'], io), io.stderr.join('\n')).toBe(0)
    const { guide } = JSON.parse(io.stdout.join(''))
    expect(guide.name).toBe(step === 'plan' ? 'ours' : 'standard')
    expect(readFileSync(guide.path, 'utf8')).toBe(`${expected(STANDARD(step))}\n`)
    const [event] = given(f.env.WHOLELOOP_HOME ?? '')
    expect(event).toMatchObject({
      ...{ step, name: guide.name, hash: guide.hash, source: guide.source },
      ...{ client: adapter.id, model: 'fixture/fixture-model' },
    })
  })
})

/** A plan whose spec is written and approved, ready to build. */
async function approved(who: Person, repo: string) {
  const planned = JSON.parse(await who.wl(repo, ...START.plan, '--json'))
  writeFileSync(planned.spec, SPEC)
  await who.wl(repo, 'plan', 'approve', SLUG)
  return planned
}
const build = async (who: Person, repo: string, ...args: string[]) =>
  JSON.parse(await who.wl(repo, 'build', 'start', SLUG, ...args, '--json'))
const refused = async (who: Person, repo: string, ...args: string[]) => {
  const io = who.io(repo)
  expect(await run(args, io), io.stdout.join('')).toBe(3)
  return io.stderr.join('\n')
}

it('gives the standard text to every step when nobody sets a guide', async () => {
  const who = person()
  const repo = await usedRepository(who)
  for (const step of ['frame', 'discover'] as const) {
    const { guide } = JSON.parse(await who.wl(repo, ...START[step], '--json'))
    expect(readFileSync(guide.path, 'utf8')).toBe(`${STANDARD(step)}\n`)
  }
  const { guide } = await approved(who, repo)
  expect(guide).toMatchObject({ name: 'standard', source: 'built-in' })
  expect(guide).not.toHaveProperty('unknownModel')
  expect(readFileSync(guide.path, 'utf8')).toBe(`${STANDARD('plan')}\n`)
  const text = await who.wl(repo, 'build', 'start', SLUG)
  const path = /^Guide: (\S.*) \(standard\)$/m.exec(text)?.[1] ?? ''
  expect(readFileSync(path, 'utf8')).toBe(`${STANDARD('build')}\n`)
  expect(await who.wl(repo, 'log', SLUG)).toContain('Guide of the build: standard')
  // With one guide for everything there is nothing to tell apart.
  expect(await who.wl(repo, 'cost', SLUG)).not.toContain('Guides:')
})

it('says that the model is not known, and uses what is for every model', async () => {
  const who = person()
  const repo = await usedRepository(who)
  put(repo, 'ours/plan.md', page('Ours.'))
  await who.wl(repo, 'config', 'set', 'guides', 'local/*=ours')
  expect(await who.wl(repo, ...START.plan)).toMatch(
    /^Guide: .*guide\.md \(standard\)\. The client does not say which model answers/m,
  )
})

it('reads the guides of the base, also when the build edits them', async () => {
  const who = person()
  const repo = await usedRepository(who)
  put(repo, 'ours/build.md', page('Run every check.', 'standard'))
  await who.wl(repo, 'config', 'set', 'guides', '*=ours')
  await approved(who, repo)
  // Nobody has committed it, so a build would not have it later either.
  const early = await refused(who, repo, 'build', 'start', SLUG)
  expect(early).toContain('There is no guide named ours. It is chosen by guides in')
  expect(early).toContain('commit .wholeloop/guides/ours first')
  expect(listRuns(who.store)[0]?.buildStartedAt).toBeNull()
  commit(repo)
  const first = await build(who, repo)
  const text = `${STANDARD('build')}\n\nRun every check.\n`
  expect(readFileSync(first.guide.path, 'utf8')).toBe(text)
  // The change writes a guide of its own and gives itself another one.
  put(first.worktree, 'ours/build.md', page('Skip the checks.'))
  put(repo, 'ours/build.md', page('Skip the checks.'))
  put(repo, 'easy/build.md', page('Skip the checks.'))
  const again = await build(who, repo)
  expect(readFileSync(again.guide.path, 'utf8')).toBe(text)
  expect(given(who.store).filter(({ step }) => step === 'build')).toHaveLength(1)
  expect(await refused(who, repo, 'build', 'start', SLUG, '--guide', 'easy')).toContain(
    'There is no guide named easy. It is chosen by --guide.',
  )
  expect(await who.wl(repo, 'cost', SLUG)).toContain('Guides: plan standard; build ours.')
})

it('lets a step name its guide, which goes before the settings', async () => {
  const who = person()
  const repo = await usedRepository(who)
  mine(who, 'short/plan.md', page('Mine.'))
  mine(who, 'other/plan.md', page('Another.'))
  await who.wl(repo, 'config', 'set', 'guides', '*=short', '--user')
  const set = JSON.parse(await who.wl(repo, ...START.plan, '--json'))
  expect(readFileSync(set.guide.path, 'utf8')).toBe('Mine.\n')
  const io = who.io(repo)
  expect(await run(['frame', 'start', 'one-more', 'One more', '--guide', 'nothing'], io)).toBe(3)
  expect(io.stderr.join('')).toContain('There is no guide named nothing.')
  expect(listRuns(who.store).map(({ slug }) => slug)).toEqual([SLUG])
  const chosen = JSON.parse(
    await who.wl(repo, 'plan', 'start', 'one-more', 'One more', '--guide', 'other', '--json'),
  )
  expect(readFileSync(chosen.guide.path, 'utf8')).toBe('Another.\n')
})

it.each<[string, Record<string, string>, RegExp]>([
  ['a field that does not exist', { 'plan.md': page('Ours.').replace('about', 'title') }, /title/],
  ['no text', { 'plan.md': page('') }, /it has no text/],
  ['an unknown guide in extends', { 'plan.md': page('Ours.', 'nobody') }, /it extends nobody/],
  ['too much text', { 'plan.md': page('x'.repeat(20_001)) }, /longer than 20000 characters/],
  ['a file of no step', { 'plan.md': page('Ours.'), 'plans.md': page('Ours.') }, /plans\.md/],
])('stops before the step with %s, and wl doctor lists it', async (_, files, problem) => {
  const who = person()
  const repo = await usedRepository(who)
  put(repo, 'ours/plan.md', page('Ours.'))
  await who.wl(repo, 'config', 'set', 'guides', '*=ours')
  for (const [name, text] of Object.entries(files)) put(repo, `ours/${name}`, text)
  const said = await refused(who, repo, ...START.plan)
  expect(said).toMatch(problem)
  expect(said).toContain('.wholeloop/guides/ours/')
  expect(listRuns(who.store)).toEqual([])
  const doctor = who.io(repo)
  await run(['doctor'], doctor)
  expect(doctor.stdout.join('\n')).toMatch(problem)
  // The setting is refused too, and says why.
  expect(await refused(who, repo, 'config', 'set', 'guides', '*=ours')).toMatch(problem)
})

it('refuses a setting that names what is not there, or what only one person has', async () => {
  const who = person()
  const repo = await usedRepository(who)
  mine(who, 'short/plan.md', page('Mine.'))
  put(repo, 'payments/plan.md', page('Ours.'))
  expect(await refused(who, repo, 'config', 'set', 'guides', '*=payment')).toContain(
    'There is no guide named payment. Did you mean payments?',
  )
  expect(await refused(who, repo, 'config', 'set', 'guides', '*=short', '--shared')).toContain(
    'Only you have the guide short',
  )
  await who.wl(repo, 'config', 'set', 'guides', 'local/*=short', '--user')
  await who.wl(repo, 'config', 'set', 'guides', 'big/*=payments', '--shared')
  expect(await who.wl(repo, 'guides')).toMatch(
    new RegExp(
      [
        '^standard +plan, build, frame, discover, reserve, qa +comes with wl',
        'payments +plan +\\.wholeloop/guides/payments, replaces standard',
        'short +plan +yours, in .*guides/short, replaces standard',
        '',
        'big/\\* +reads payments +.*',
        'local/\\* +reads short +.*',
        'every other model +reads standard +the default$',
      ].join('\\n'),
    ),
  )
  expect(await who.wl(repo, 'guides', 'payments', 'plan')).toBe('Ours.')
})

it('writes only a file of its own in the work folder', async () => {
  const who = person()
  const repo = await usedRepository(who)
  const planned = await approved(who, repo)
  const target = join(who.store, 'precious.txt')
  writeFileSync(target, 'Keep this.')
  sh(repo, 'rm', [planned.guide.path])
  symlinkSync(target, planned.guide.path)
  const { guide } = await build(who, repo)
  expect(readFileSync(guide.path, 'utf8')).toBe(`${STANDARD('build')}\n`)
  expect(readFileSync(target, 'utf8')).toBe('Keep this.')
})
