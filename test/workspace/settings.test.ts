// Settings stay with the person unless the repository shares a file (#463).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { builtChange, contents, FILES, person, usedRepository } from '../helpers/own-folder.js'
import { run as sh, tempRepo } from '../helpers/temp.js'

const FILE = '.wholeloop/config.json'
const SHARED = { ...FILES, [FILE]: '{ "limit": 5 }\n' }

const settingOf = async (who: ReturnType<typeof person>, repo: string, key: string) => {
  const { settings } = JSON.parse(await who.wl(repo, 'config', 'show', '--json'))
  const { value, source, sourceFile } = settings.find(
    (setting: { key: string }) => setting.key === key,
  )
  return [value, sourceFile ?? source]
}

describe('wl config set', () => {
  it.each([
    ['for the person', FILES, [], 'your settings for this repository', false],
    ['for the team', FILES, ['--shared'], 'file', true],
    ['for every repository', FILES, ['--user'], 'per-user config.json', false],
    ['next to a shared file', SHARED, [], 'file', true],
    ['next to a shared file, for the team', SHARED, ['--shared'], 'file', true],
    ['next to a shared file, everywhere', SHARED, ['--user'], 'per-user config.json', false],
  ])('writes a setting %s', async (_name, files, flags, source, inFile) => {
    const who = person()
    const repo = tempRepo(files)
    const before = contents(repo)
    await who.wl(repo, 'config', 'set', 'run-review', 'on', ...flags)
    expect(await settingOf(who, repo, 'run-review')).toEqual(['on', source])
    const file = join(repo, FILE)
    expect(existsSync(file) && 'run-review' in JSON.parse(readFileSync(file, 'utf8'))).toBe(inFile)
    if (!inFile) expect(contents(repo)).toEqual(before)
  })

  it('reads the repository first, then the person here, then the person everywhere', async () => {
    const who = person()
    const [repo, other] = [tempRepo(), tempRepo()]
    expect(await settingOf(who, repo, 'plan-model')).toEqual(['', 'default'])
    await who.wl(repo, 'config', 'set', 'plan-model', 'everywhere', '--user')
    expect(await settingOf(who, repo, 'plan-model')).toEqual(['everywhere', 'per-user config.json'])
    await who.wl(repo, 'config', 'set', 'plan-model', 'here')
    const here = ['here', 'your settings for this repository']
    expect(await settingOf(who, repo, 'plan-model')).toEqual(here)
    expect(await settingOf(who, other, 'plan-model')).toEqual([
      'everywhere',
      'per-user config.json',
    ])
    await who.wl(repo, 'config', 'set', 'plan-model', 'team', '--shared')
    expect(await settingOf(who, repo, 'plan-model')).toEqual(['team', 'file'])
  })

  it('writes checks, bindings and recipes to the same place', async () => {
    const who = person()
    const repo = tempRepo()
    await who.wl(repo, 'config', 'add-check', 'test', 'true')
    const shown = await who.wl(repo, 'config', 'bind', 'notify.person', 'command', 'cat')
    expect(await who.wl(repo, 'config', 'show', '--all')).toContain(
      'Settings (your settings for this repository):',
    )
    expect(shown).toContain('  test: true')
    expect(shown).toContain('  notify.person: command · cat')
    expect(existsSync(join(repo, '.wholeloop'))).toBe(false)
    // A shared binding of one point leaves the person's binding of another in force.
    await who.wl(repo, 'config', 'bind', 'tasks.queue', 'command', 'list', '--shared')
    const both = await who.wl(repo, 'config', 'show')
    expect(both).toContain('notify.person: command · cat')
    expect(both).toContain('tasks.queue: command · list')
  })

  it('keeps the way back to the repository layout', async () => {
    const who = person({ WHOLELOOP_WORKSPACE: undefined })
    // The test run itself asks for the repository layout, so only the settings decide here.
    const chosen = process.env.WHOLELOOP_WORKSPACE
    delete process.env.WHOLELOOP_WORKSPACE
    try {
      const [repo, other] = [tempRepo(), tempRepo()]
      expect(await who.wl(repo, 'plan', 'start', 'first-idea', 'First')).toContain(who.projects)
      await who.wl(repo, 'config', 'set', 'workspace', 'repository')
      expect(existsSync(join(repo, '.wholeloop'))).toBe(false)
      expect(await who.wl(repo, 'plan', 'start', 'second-idea', 'Second')).toContain(
        'Spec: .wholeloop/work/second-idea/spec.md',
      )
      expect(await who.wl(other, 'plan', 'start', 'third-idea', 'Third')).toContain(who.projects)
      await who.wl(other, 'config', 'set', 'workspace', 'repository', '--user')
      expect(await who.wl(other, 'plan', 'start', 'fourth-idea', 'Fourth')).toContain(
        'Spec: .wholeloop/work/fourth-idea/spec.md',
      )
    } finally {
      process.env.WHOLELOOP_WORKSPACE = chosen
    }
  })

  it('keeps the repository layout when builds run in the person’s checkout', async () => {
    const who = person()
    const repo = tempRepo()
    await who.wl(repo, 'config', 'set', 'worktrees', 'off')
    expect(await who.wl(repo, 'plan', 'start', 'first-idea', 'First')).toContain(
      'Spec: .wholeloop/work/first-idea/spec.md',
    )
  })

  it('refuses to be for everyone and for the team at once', async () => {
    const who = person()
    const io = who.io(tempRepo())
    expect(await run(['config', 'set', 'chain', 'off', '--user', '--shared'], io)).toBe(2)
  })
})

describe('wl config personal', () => {
  it('moves a file nobody shared to the person’s settings, as wl doctor offers', async () => {
    const who = person()
    const repo = tempRepo()
    await who.wl(repo, 'config', 'set', 'limit', '2')
    mkdirSync(join(repo, '.wholeloop'))
    writeFileSync(join(repo, FILE), '{ "limit": 5, "chain": "off" }')
    const doctor = who.io(repo)
    await run(['doctor'], doctor)
    expect(doctor.stdout.join('\n')).toContain('run wl config personal to keep it as your own')
    await who.wl(repo, 'config', 'personal')
    expect(existsSync(join(repo, FILE))).toBe(false)
    const own = 'your settings for this repository'
    expect(await settingOf(who, repo, 'limit')).toEqual([5, own])
    expect(await settingOf(who, repo, 'chain')).toEqual(['off', own])
  })

  it.each([
    ['is committed', SHARED],
    ['is not there', FILES],
  ])('leaves a file that %s', async (_name, files) => {
    const repo = tempRepo(files)
    const before = contents(repo)
    expect(await run(['config', 'personal'], person().io(repo))).toBe(3)
    expect(contents(repo)).toEqual(before)
  })
})

it('names in the build report a check that changed after the build started', async () => {
  const who = person()
  const repo = await usedRepository(who)
  const { worktree } = await builtChange(who, repo)
  const slug = 'collapse-spaces-in-titles'
  await who.wl(repo, 'build', 'start', slug)
  await who.wl(repo, 'config', 'add-check', 'test', 'true', '--replace')
  await who.wl(repo, 'config', 'add-check', 'lint', 'true')
  const line =
    'The checks changed after the build started: test runs another command, lint was added.'
  writeFileSync(join(worktree, 'notes.txt'), 'a follow-up\n')
  // The criterion needs a check that names its test, so the attempt cannot pass; the line is there.
  const io = who.io(worktree)
  await run(['check', '--for', slug], io)
  expect(io.stdout.join('\n')).toContain(line)
  const finish = who.io(worktree)
  await run(['build', 'finish', slug], finish)
  expect(finish.stdout.join('\n')).toContain(line)
  expect(sh(repo, 'git', ['status', '--porcelain'])).toBe('')
})
