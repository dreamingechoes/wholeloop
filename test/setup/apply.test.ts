// Applying writes what the page showed, for the person unless they share it, and only once (#483).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { readProjectConfig } from '../../src/check/config.js'
import { run } from '../../src/cli/run.js'
import { setupReport } from '../../src/contracts/setup.js'
import { matches } from '../../src/contracts/validate.js'
import { contents } from '../helpers/own-folder.js'
import { machine, project } from './fixture.js'

const ready = () => {
  const repo = project()
  writeFileSync(join(repo, '.env'), 'TOKEN=fixture\n')
  return repo
}
const shared = (repo: string) =>
  JSON.parse(readFileSync(join(repo, '.wholeloop', 'config.json'), 'utf8'))

it('applies the page for the person, names every file outside, and has nothing left to do', async () => {
  const f = machine()
  const repo = ready()
  const before = contents(repo)
  const { code, out } = await f.apply(repo)
  expect(code, out).toBe(0)
  expect(contents(repo)).toEqual(before)
  const personal = f.here(() => readProjectConfig(repo))
  expect(personal).toMatchObject({
    'worktree-links': '.env',
    bindings: { 'maintenance.dependencies': { channel: 'command' } },
  })
  expect(Object.keys(personal ?? {}).sort()).toEqual(['bindings', 'worktree-links'])
  const skills = join(f.env.CLAUDE_CONFIG_DIR ?? '', 'skills')
  expect(existsSync(join(skills, 'wl-plan', 'SKILL.md'))).toBe(true)
  const listed = out.split('Written outside the repository:\n')[1]?.split('\n') ?? []
  expect(listed.slice(0, 3).map((line) => line.trim())).toEqual([
    skills,
    join(f.env.CLAUDE_CONFIG_DIR ?? '', 'settings.json'),
    expect.stringMatching(/settings\/.+\.json$/),
  ])
  const after = f.everything(repo)
  const again = await f.call(repo, ['--apply'])
  expect(again).toMatchObject({ code: 0, out: expect.stringContaining('already has all of it') })
  expect((await f.call(repo, [])).out).toContain('Next: wl setup --try')
  expect(f.everything(repo)).toEqual(after)
})

it('honours a changed choice and one that is left out', async () => {
  const f = machine(['claude', 'opencode'])
  const repo = ready()
  const { code, out } = await f.apply(
    repo,
    ...['client=opencode', 'models=fixture/plan,fixture/build', 'approvals=spec'],
    ...['links=none', 'recipes=none'],
  )
  expect(code, out).toBe(0)
  expect(f.here(() => readProjectConfig(repo))).toEqual({
    'run-client': 'opencode',
    'plan-model': 'fixture/plan',
    'build-model': 'fixture/build',
    approvals: 'spec',
  })
  expect(existsSync(join(f.env.CLAUDE_CONFIG_DIR ?? '', 'skills'))).toBe(false)
  const page = await f.look(repo)
  expect(page.choices.slice(0, 2)).toMatchObject([
    { value: 'opencode', reason: 'already chosen', set: true },
    { value: 'spec', set: true },
  ])
  expect(page.choices.map(({ name }: { name: string }) => name)).not.toContain('models')
  const show = f.io(repo)
  await run(['config', 'show'], show)
  expect(show.stdout.join('\n')).toContain('Headless build: opencode fixture/build')
})

it('shares only the choices of the repository, never the client or its models', async () => {
  const f = machine(['claude', 'opencode'])
  const repo = ready()
  const before = contents(repo)
  const { code, out } = await f.apply(
    repo,
    ...['--shared', 'client=opencode', 'models=fixture/one', 'approvals=spec'],
  )
  expect(code, out).toBe(0)
  const { '.wholeloop': _folder, '.wholeloop/config.json': _file, ...rest } = contents(repo)
  expect(rest).toEqual(before)
  expect(Object.keys(shared(repo)).sort()).toEqual(['approvals', 'bindings', 'worktree-links'])
  expect(f.here(() => readProjectConfig(repo))).toEqual({
    'run-client': 'opencode',
    'run-model': 'fixture/one',
  })
})

it('keeps what the team or the person already set', async () => {
  const f = machine()
  const repo = ready()
  mkdirSync(join(repo, '.wholeloop'))
  const team = { approvals: 'spec', 'worktree-links': '.env.team' }
  writeFileSync(join(repo, '.wholeloop', 'config.json'), JSON.stringify(team))
  const { choices } = await f.look(repo)
  expect(choices).toContainEqual(expect.objectContaining({ name: 'approvals', value: 'spec' }))
  expect(choices).toContainEqual(
    expect.objectContaining({ name: 'links', value: '.env.team', set: true }),
  )
  expect((await f.apply(repo)).code).toBe(0)
  expect(shared(repo)).toEqual(team)
  const refused = await f.apply(repo, 'approvals=spec-and-result')
  expect(refused).toMatchObject({
    code: 3,
    err: expect.stringContaining('approvals is spec for everyone who uses this repository'),
  })
})

it('applies nothing once the repository is not the one of the page', async () => {
  const f = machine()
  const repo = project()
  const { code } = await f.look(repo)
  writeFileSync(join(repo, '.env'), 'TOKEN=fixture\n')
  const before = f.everything(repo)
  for (const args of [['--apply', code], ['--apply']]) {
    const refused = await f.call(repo, args)
    expect(refused.code).toBe(3)
    expect(refused.err).toContain('read wl setup')
  }
  expect(f.everything(repo)).toEqual(before)
})

it.each([
  [['colour=blue'], 2, 'Write each choice as'],
  [['client=codex'], 3, 'codex is not on your PATH.'],
  [['client=example'], 3, 'example is not a client that wl knows.'],
  [['approvals=always'], 3, 'approvals must be one of'],
  [['models=one,two,three'], 3, 'models takes one model'],
  [['links=../secrets'], 3, 'worktree-links takes none or paths inside'],
  [['recipes=unknown'], 3, 'Unknown recipe unknown.'],
])('refuses %j before writing anything', async (choices, code, message) => {
  const f = machine()
  const repo = ready()
  const before = f.everything(repo)
  const refused = await f.apply(repo, ...choices)
  expect(refused.code).toBe(code)
  expect(refused.err).toContain(message)
  expect(f.everything(repo)).toEqual(before)
})

it('names no file that it cannot change, and proposes it only once', async () => {
  const f = machine()
  const repo = ready()
  const settings = join(f.env.CLAUDE_CONFIG_DIR ?? '', 'settings.json')
  mkdirSync(f.env.CLAUDE_CONFIG_DIR ?? '', { recursive: true })
  writeFileSync(settings, '{ "permissions": \n')
  expect((await f.look(repo)).outside).not.toContain(settings)
  const { code, out } = await f.apply(repo)
  expect(code, out).toBe(0)
  expect(out).toContain('could not be changed safely, so it was left alone')
  expect(readFileSync(settings, 'utf8')).toBe('{ "permissions": \n')
  expect((await f.call(repo, ['--apply'])).out).toContain('already has all of it')
})

it('reports what it applied, and that nothing is left, in its published shape', async () => {
  const f = machine()
  const repo = ready()
  for (const applied of [
    { client: { id: 'claude', status: 'installed' }, recipes: ['npm-updates'] },
    { settings: [], recipes: [], outside: [] },
  ]) {
    const { schema, ...result } = JSON.parse((await f.apply(repo, '--json')).out)
    expect(schema).toBe('wholeloop/setup@1')
    expect(matches(setupReport, result)).toBe(true)
    expect(result.applied).toMatchObject(applied)
  }
})

it('leaves the settings alone when a file of the person is where a skill goes', async () => {
  const f = machine()
  const repo = ready()
  const skill = join(f.env.CLAUDE_CONFIG_DIR ?? '', 'skills', 'wl-plan')
  mkdirSync(skill, { recursive: true })
  writeFileSync(join(skill, 'SKILL.md'), 'mine\n')
  const refused = await f.apply(repo)
  expect(refused).toMatchObject({ code: 3, err: expect.stringContaining('Nothing was applied.') })
  expect(f.here(() => readProjectConfig(repo))).toBeNull()
})

it.each([[['--apply', 'links=.env']], [['--try']]])(
  'refuses %j to a headless turn, which can still look',
  async (args) => {
    const f = machine()
    const repo = ready()
    const refused = await f.call(repo, args, { WHOLELOOP_HEADLESS: 'fixture-run' })
    expect(refused.code).toBe(3)
    expect(f.here(() => readProjectConfig(repo))).toBeNull()
  },
)
