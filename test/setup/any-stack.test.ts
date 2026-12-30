// A project that wl has never heard of gets ready by answering (#639): the command that proves a change,
// what runs before it, and a trial that asks again when one of them was wrong.
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { LOGIN, writeExecutable } from '../../measure/smoke/executable.js'
import { readProjectConfig } from '../../src/check/config.js'
import { run } from '../../src/cli/run.js'
import { setupReport } from '../../src/contracts/setup.js'
import { matches } from '../../src/contracts/validate.js'
import { testFiles } from '../../src/setup/test-files.js'
import { run as sh } from '../helpers/temp.js'
import { machine, project } from './fixture.js'

// An invented language, whose files and tools no list has.
const UNKNOWN = {
  'main.zz': 'title := trim text\n',
  'prove.sh': '#!/bin/sh\ntest -e parts/ready && echo "all proven"\n',
  'collect.sh': '#!/bin/sh\nmkdir -p parts && touch parts/ready\n',
  '.gitignore': 'parts/\n',
  'CONTRIBUTING.md':
    'Run `./collect.sh parts` once. Then `./prove.sh --check` says if it is right.\n',
}
function unknown(files: Record<string, string> = UNKNOWN) {
  const repo = project(files)
  for (const file of Object.keys(files).filter((name) => name.endsWith('.sh'))) {
    chmodSync(join(repo, file), 0o755)
    sh(repo, 'git', ['update-index', '--chmod=+x', file])
  }
  sh(repo, 'git', ['commit', '--quiet', '--allow-empty', '-m', 'test: let the scripts run'])
  return repo
}

function terminal() {
  const f = machine()
  writeExecutable(join(f.bin, 'ps'), LOGIN)
  const talk = async (repo: string, ...typed: string[]) => {
    const asked: string[] = []
    const io = f.io(repo)
    const line = async (question: string) => {
      asked.push(question.trim())
      return typed.shift() ?? null
    }
    const code = await run(['setup'], { ...io, line })
    return { code, asked, left: typed, out: io.stdout.join('\n'), err: io.stderr.join('\n') }
  }
  const settings = (repo: string) => f.here(() => readProjectConfig(repo))
  return { ...f, talk, settings }
}
const titles = (out: string) => [...out.matchAll(/^\d of \d {2}(.+)$/gm)].map(([, title]) => title)

it('asks first which command proves a change, and wl check runs the answer', async () => {
  const f = terminal()
  const repo = unknown()
  const before = f.everything(repo)
  const { code, out, err, left } = await f.talk(
    ...([repo, '', '1', './collect.sh', 'none', '2', '', '', 'none', '', 'y', 'y', ''] as const),
  )
  expect(code, out + err).toBe(0)
  expect(left).toEqual([])
  expect(titles(out).slice(0, 4)).toEqual([
    'Which command proves that a change works?',
    'Does anything have to run first in a new copy of the project?',
    expect.stringMatching(/^Which files are tests\?/),
    'How do you want to work?',
  ])
  expect(out).toMatch(/1 {2}\.\/prove\.sh --check {2}from CONTRIBUTING\.md/)
  // It has no recommended answer, so Enter chooses nothing.
  expect(out).toContain('Write a number or a command, or none to go on without it.')
  expect(out).not.toContain('In the way')
  expect(out).not.toContain('Still in the way')
  expect(out).toMatch(/This will be set, only for you\n {2}check check +\.\/prove\.sh --check\n/)
  expect(out).toContain('A build can work here.')
  expect(f.settings(repo)).toMatchObject({
    checks: [{ name: 'check', command: './prove.sh --check' }],
    setup: './collect.sh',
    'test-paths': 'none',
  })
  // The answers are only for this person.
  expect(f.everything(repo)[0]).toEqual(before[0])
  const checked = JSON.parse(await f.wl(repo, 'check', '--list', '--json'))
  expect(checked.checks).toMatchObject([{ command: './prove.sh --check' }])
  // Nothing of it is asked again.
  expect(titles((await f.talk(repo)).out)).not.toContain(
    'Which command proves that a change works?',
  )
})

it('asks again when the trial says that a command was wrong', async () => {
  const f = terminal()
  const repo = unknown()
  const answers = ['./prove-all', 'none', '', '', '', '', 'none', '', 'y', 'y']
  const { code, out, err, left } = await f.talk(
    ...[repo, ...answers, 'y', './prove.sh', './collect.sh', 'y', '', 'n'],
  )
  expect(left).toEqual(['n'])
  expect(code, out + err).toBe(0)
  const [first = '', second = ''] = out.split('This will be set, only for you').slice(1)
  expect(first).toMatch(/could not run: .*prove-all/)
  expect(second).toContain('A build can work here.')
  expect(f.settings(repo)).toMatchObject({
    checks: [{ command: './prove.sh' }],
    setup: './collect.sh',
  })
})

it('goes on without a command, and says that nothing can be built', async () => {
  const f = terminal()
  const repo = unknown({ 'main.zz': 'title := trim text\n' })
  const { code, out } = await f.talk(repo, 'none', '2', '', '', 'none', '', 'y', 'n')
  expect(code, out).toBe(0)
  expect(out).toContain('Write a command, as you run it yourself.')
  expect(out).toContain('Nothing can be built here until a command proves a change.')
  expect(out).not.toContain('Does anything have to run first')
  expect(out).toContain('2 of 5  How do you want to work?')
  expect(out).toContain('Still in the way:\n  Checks: No command proves that a change works.')
  expect(f.settings(repo)).not.toHaveProperty('checks')
})

it('takes several commands from a client, with their names, and shares them when it is asked', async () => {
  const f = machine()
  const repo = unknown()
  const { schema: _, ...page } = await f.look(repo)
  expect(matches(setupReport, page)).toBe(true)
  const { code, project: about, blocked } = page
  expect(about).toMatchObject([
    {
      ...{ name: 'check', several: true },
      options: [{ value: './prove.sh --check', from: 'CONTRIBUTING.md' }],
    },
    { name: 'prepare' },
    { name: 'tests', options: [{ recommended: true }, { value: 'none' }] },
  ])
  expect(blocked).toMatchObject([{ name: 'Checks' }])
  // Where there is nobody to ask, the page says it too.
  expect((await f.call(repo, ['--page'])).out).toMatch(
    /\.\/prove\.sh --check +from CONTRIBUTING\.md/,
  )
  const answers = [
    'check=./prove.sh, all',
    'check.style=./style',
    'check=./test',
    'prepare=none',
    'tests=qa/**,**/*.proof',
  ]
  const args = ['--apply', code, ...answers, 'client=none', 'approvals=none']
  const seen = JSON.parse((await f.call(repo, [...args, '--shared', '--preview', '--json'])).out)
  const file = expect.stringMatching(/\/\.wholeloop\/config\.json$/)
  expect(seen.preview.checks).toEqual([
    { name: 'check', command: './prove.sh, all', file },
    { name: 'style', command: './style', file },
    { name: 'test', command: './test', file },
  ])
  const applied = await f.call(repo, [...args, '--shared'])
  expect(applied.code, applied.err).toBe(0)
  expect(applied.out).toContain('Set the check style to ./style in ')
  const shared = JSON.parse(readFileSync(join(repo, '.wholeloop/config.json'), 'utf8'))
  expect(shared).toEqual({
    checks: [
      { name: 'check', command: './prove.sh, all' },
      { name: 'style', command: './style' },
      { name: 'test', command: './test' },
    ],
    'test-paths': 'qa/**,**/*.proof',
  })
})

it('asks for the command when the one of a convention does not work', async () => {
  const f = terminal()
  const repo = unknown({ ...UNKNOWN, Makefile: 'check:\n\t./prove-it-all\n' })
  const { code, out, err, left } = await f.talk(
    ...([repo, '', '', '', 'none', '', 'y', 'y', 'y', './prove.sh', './collect.sh', 'y'] as const),
  )
  expect(code, out + err).toBe(0)
  expect(left).toEqual([])
  expect(out).toMatch(/Checks +check, from Makefile \(Make\)/)
  expect(titles(out)[0]).toBe('How do you want to work?')
  expect(titles(out)).toContain('Which command proves that a change works?')
  expect(out).toContain('A build can work here.')
  expect(f.settings(repo)).toMatchObject({
    checks: [{ command: './prove.sh' }],
    setup: './collect.sh',
  })
})

it('takes from a client the command that corrects a convention', async () => {
  const f = machine()
  const repo = unknown({ ...UNKNOWN, Makefile: 'check:\n\t./prove-it-all\n' })
  const { code } = await f.look(repo)
  const args = ['--apply', code, 'check.prove=./prove.sh', 'client=none', 'approvals=none']
  const applied = await f.call(repo, args)
  expect(applied.code, applied.err).toBe(0)
  expect(await f.wl(repo, 'check', '--list')).toBe('prove: ./prove.sh')
})

it('asks nothing when a check is known, whatever the project also names', async () => {
  const f = machine()
  const known = project({ ...UNKNOWN, 'package.json': '{"scripts":{"test":"./prove.sh"}}\n' })
  const names = async (repo: string) =>
    ((await f.look(repo)).project ?? []).map(({ name }: { name: string }) => name)
  expect(await names(known)).toEqual([])
  const declared = unknown()
  expect(await names(declared)).toEqual(['check', 'prepare', 'tests'])
  await f.wl(declared, 'config', 'add-check', 'prove', './prove.sh')
  expect(await names(declared)).toEqual([])
  // A lockfile says what a new copy needs, whatever proves the change.
  const locked = { 'package.json': '{}\n', 'package-lock.json': '{}\n', 'test/a.zz': '' }
  expect(await names(unknown({ ...UNKNOWN, ...locked }))).toEqual(['check'])
})

const TOOL = {
  ...UNKNOWN,
  'prove.sh': '#!/bin/sh\necho "2 to do"\necho "DONE trims titles in 3 ticks"\nmkdir -p out\n',
  'proofs/titles.zz': 'trims titles\n',
}
const FORMAT = 'passed=DONE {name} in {any};failed=BROKEN {name} in {any}'

it('asks how to read the tests, and keeps only a way that reads one', async () => {
  const f = terminal()
  const repo = unknown(TOOL)
  const ready = ['./prove.sh', 'none', '1', '2', '', '', 'none', '', 'y', 'y']
  const wrong = ['2', 'OK {name}', 'KO {name}', '1', 'out/report.xml']
  const right = ['2', 'DONE {name} in {any}', 'BROKEN {name} in {any}']
  const { code, out, err, left } = await f.talk(repo, ...ready, ...wrong, ...right)
  expect(code, out + err).toBe(0)
  expect(left).toEqual([])
  expect(out).toMatch(/1 {2}proofs\/\*\* +from proofs\/titles\.zz/)
  // Said once with the question, and once by the trial of the report that nobody wrote.
  expect(out.match(/wl cannot read which tests ran/g)).toHaveLength(2)
  expect(out).toContain('    DONE trims titles in 3 ticks')
  expect(out).toContain('Nothing was set: no line of that output is like these.')
  expect(out).toContain('Nothing was set: this check did not write the report out/report.xml.')
  expect(f.settings(repo)).toMatchObject({ 'test-paths': 'proofs/**', 'test-format': FORMAT })
  expect(f.settings(repo)).not.toHaveProperty('test-report')
})

it('says to a client what the checks print, and tries the way that it proposes', async () => {
  const f = machine()
  const repo = unknown(TOOL)
  await f.wl(repo, 'config', 'add-check', 'prove', './prove.sh')
  const settings = () => f.here(() => readProjectConfig(repo))
  const tried = async (...args: string[]) => {
    const { code, out } = await f.call(repo, ['--try', ...args, '--json'])
    return { code, ...JSON.parse(out) }
  }
  expect(await tried()).toMatchObject({
    ...{ code: 0, passed: true },
    tests: { read: 0, lines: ['DONE trims titles in 3 ticks'] },
  })
  expect((await f.call(repo, ['--try'])).out).toContain('wl setup --try test-report=<file>')
  expect(await tried('test-format=passed=OK {name};failed=KO {name}')).toMatchObject({
    ...{ code: 1, passed: true },
    tests: { read: 0, problem: 'no line of the output is like the ones in test-format' },
  })
  expect(settings()).not.toHaveProperty('test-format')
  expect(await tried(`test-format=${FORMAT}`, '--shared')).toMatchObject({
    ...{ code: 0, tests: { read: 1, from: 'format' } },
  })
  const shared = JSON.parse(readFileSync(join(repo, '.wholeloop/config.json'), 'utf8'))
  expect(shared).toEqual({ 'test-format': FORMAT })
  expect((await f.call(repo, ['--try', 'test-format=DONE'])).code).toBe(3)
  expect((await f.call(repo, ['--try', 'colour=blue'])).code).toBe(2)
})

it.each<[string, string[], string[] | null]>([
  ['a usual folder', ['src/a.zz', 'app/tests/a.zz'], null],
  ['a usual name', ['src/a.zz', 'src/a_test.zz'], null],
  ['a name in another case', ['src/TitlesTest.zz'], null],
  ['a capital in a class', ['src/ATest.zz'], null],
  ['a folder of its own', ['qa/a.zz', 'qa/b.zz', 'app/checks/c.zz'], ['qa/**', 'app/checks/**']],
  ['a word before the name', ['src/check_titles.zz', 'src/titles.zz'], ['**/*check*.zz']],
  ['what only contains a word', ['src/latest.zz', 'src/inspector/a.zz'], []],
  ['what runs or describes them', ['scripts/run_checks.sh', 'docs/checks/a.md', 'check.sh'], []],
])('finds the tests in %s', (_, paths, expected) => {
  expect(testFiles(paths)?.map(({ command }) => command) ?? null).toEqual(expected)
})

it('asks once which files decide a check that names none', async () => {
  const f = machine()
  const named = unknown()
  const config = (command: string) => JSON.stringify({ checks: [{ name: 'proof', command }] })
  const decides = async (repo: string) =>
    (await f.look(repo)).project?.find(({ name }: { name: string }) => name === 'decides')
  for (const [command, asks] of [
    ['./prove.sh --check', false],
    ['zz-prove --all', true],
  ] as const) {
    mkdirSync(join(named, '.wholeloop'), { recursive: true })
    writeFileSync(join(named, '.wholeloop', 'config.json'), config(command))
    expect(Boolean(await decides(named)), command).toBe(asks)
  }
  expect((await decides(named)).ask).toContain('Which files decide what zz-prove --all checks?')
  const { code } = await f.look(named)
  const { code: exit, out } = await f.call(named, ['--apply', code, 'decides=rules/**,prove.sh'])
  expect(exit, out).toBe(0)
  expect(f.here(() => readProjectConfig(named))).toMatchObject({
    'check-files': 'rules/**,prove.sh',
  })
  expect(await decides(named)).toBeUndefined()
})
