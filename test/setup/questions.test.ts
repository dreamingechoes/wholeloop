// The questions of wl setup: only what is open, nothing written before a yes, and the same settings as the
// commands that a person would write by hand (#627).
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { LOGIN, writeExecutable } from '../../measure/smoke/executable.js'
import { readProjectConfig, writeTarget } from '../../src/check/config.js'
import { run } from '../../src/cli/run.js'
import { setupReport } from '../../src/contracts/setup.js'
import { matches } from '../../src/contracts/validate.js'
import { storedPolicy } from '../../src/policy/policy.js'
import { resolveChoices } from '../../src/run/choice.js'
import { readUserConfig } from '../../src/state/store.js'
import { machine, project } from './fixture.js'

function terminal(clients = ['claude'], extra: NodeJS.ProcessEnv = {}) {
  const f = machine(clients, extra)
  // The tests can run inside a client, and here a person sits at a terminal.
  writeExecutable(join(f.bin, 'ps'), LOGIN)
  /** Runs wl setup and writes one answer after each question. What is left out is the end of the input. */
  const talk = async (repo: string, ...typed: string[]) => {
    const asked: string[] = []
    const io = f.io(repo)
    const code = await run(['setup'], {
      ...io,
      line: async (question) => {
        asked.push(question.trim())
        return typed.shift() ?? null
      },
    })
    return { code, asked, left: typed, out: io.stdout.join('\n'), err: io.stderr.join('\n') }
  }
  const policy = (repo: string) => f.here(() => storedPolicy(f.store, repo))
  const settings = (repo: string) => f.here(() => readProjectConfig(repo))
  return { ...f, talk, policy, settings }
}
const titles = (out: string) => [...out.matchAll(/^\d of \d {2}(.+)$/gm)].map(([, title]) => title)
const bare = { 'package.json': '{"scripts":{"test":"node --test"}}\n' }

it('asks five questions at most, and writes nothing until the summary is accepted', async () => {
  const f = terminal(['claude', 'codex'])
  const repo = project()
  const before = f.everything(repo)
  const no = await f.talk(repo, '', '1', '1', '', '', '', 'n')
  expect(no.code).toBe(1)
  expect(titles(no.out)).toEqual([
    'How do you want to work?',
    'Which clients can work in this project?',
    'Where are the tasks?',
    expect.stringMatching(/^Which of these should wl read\? Found: package-lock\.json/),
    expect.stringContaining('several times more'),
  ])
  expect(no.out).toContain('This will be set, only for you')
  expect(no.out).toContain('Nothing was written.')
  expect(f.everything(repo)).toEqual(before)
  // The input can end at any question, as when the terminal is closed.
  for (const typed of [[], ['1'], ['1', '1'], ['1', '1', '1', '1', '1']]) {
    expect((await f.talk(repo, ...typed)).code).toBe(1)
    expect(f.everything(repo)).toEqual(before)
  }
})

it('ends in the same settings as the commands, and in no file of the repository', async () => {
  const f = terminal(['claude', 'opencode'])
  const repo = project(bare)
  const { code, out, err, left } = await f.talk(
    ...([repo, 'x', '1', 'opencode', '2', 'fixture/one', 'github-issues', '', 'y', 'n'] as const),
  )
  expect(code, out + err).toBe(0)
  expect(left).toEqual([])
  expect(out).toContain('Write a number from 1 to 3.')
  expect(titles(out)).toHaveLength(4)
  expect(out).toMatch(/run-client +opencode\n +run-model +fixture\/one\n/)
  expect(out).toMatch(/recipe +github-issues/)
  // Its gh answers nothing, and that is not an empty queue.
  expect(out).toContain('github-issues could not read its tasks.')
  const written = f.settings(repo)
  expect(written).toMatchObject({ 'run-client': 'opencode', 'run-model': 'fixture/one' })
  expect(Object.keys(written?.bindings ?? {})).toContain('tasks.queue')

  const byHand = terminal(['claude', 'opencode'])
  const other = project(bare)
  await byHand.wl(other, 'config', 'set', 'run-client', 'opencode')
  await byHand.wl(other, 'config', 'set', 'run-model', 'fixture/one')
  await byHand.wl(other, 'config', 'apply', 'github-issues')
  await byHand.wl(other, 'config', 'set', 'flow', 'light')
  expect(byHand.settings(other)).toEqual(written)
  expect((await f.talk(repo)).out).not.toContain('Which clients')
})

it('uses only the chosen clients, each for its part, and leaves other repositories alone', async () => {
  const f = terminal(['claude', 'codex', 'opencode'])
  const [repo, other] = [project(bare), project(bare)]
  // For every repository, this person builds the hard tasks with a client that this project leaves out.
  await f.wl(repo, 'config', 'set', 'build-hard-client', 'claude', '--user')
  await f.wl(repo, 'config', 'set', 'build-hard-model', 'fixture/costly', '--user')
  const parts = ['', 'opencode:fixture/small:7b', 'gemini', '', '', 'opencode']
  const { code, out, err } = await f.talk(
    ...([repo, '2', 'codex,opencode', '3', ...parts, 'none', '', 'y', 'n'] as const),
  )
  expect(code, out + err).toBe(0)
  expect(out).toContain('Choose one of codex, opencode')
  const choices = (where: string) =>
    resolveChoices({
      repository: f.settings(where),
      user: readUserConfig(f.store),
      fallback: { client: 'claude', from: '' },
    })
  const { run: whole, plan, build, review, levels } = choices(repo)
  expect([whole, plan, build, levels?.hard].map((one) => one?.client)).toEqual(
    Array(4).fill('codex'),
  )
  expect(levels?.hard.model).toBeNull()
  expect(levels?.easy).toMatchObject({ client: 'opencode', model: 'fixture/small:7b' })
  expect(review.client).toBe('opencode')
  expect(out).toMatch(/skills +of wl, for codex/)
  expect(out).not.toMatch(/for claude/)
  expect(f.settings(other)).toBeNull()
  expect(choices(other).levels?.hard).toMatchObject({ client: 'claude', model: 'fixture/costly' })
})

it('gives a policy only after its limits, and never to a team', async () => {
  const f = terminal()
  const repo = project(bare)
  const { code, out, err } = await f.talk(
    repo,
    '3',
    'none',
    '1',
    '1',
    'github-issues',
    '',
    'y',
    'n',
  )
  expect(code, out + err).toBe(0)
  const [before = '', after = ''] = out.split('Set review-minimum')
  for (const limit of [/3 attempts, 300 changed lines, 60k tokens/, /ends in 7 days/, /8 or more/])
    expect(before).toMatch(limit)
  expect(after).toMatch(/Granted policy-/)
  expect(f.policy(repo)).toMatchObject({
    ...{ until: 'draft', points: ['spec', 'result'], kinds: ['fix', 'feat'], questions: 'model' },
    ...{ attempts: 3, maxDiff: 300, review: { by: 'angles', minimum: 8 }, withoutWalls: true },
    tokens: { run: 60_000, day: 160_000 },
  })

  const shared = project(bare)
  const { code: page } = await f.look(shared)
  const applied = await f.call(shared, [
    ...['--apply', page, 'work=alone', 'alone.walls=none', 'tasks=github-issues', '--shared'],
  ])
  expect(applied.code, applied.err).toBe(0)
  const file = f.everything(shared)[0]?.['.wholeloop/config.json'] ?? ''
  expect(Object.keys(JSON.parse(file))).toEqual(['bindings'])
  expect(f.settings(shared)).toMatchObject({ approvals: 'none', 'review-minimum': 8 })
  expect(applied.out).toMatch(/Granted policy-/)
})

it('proposes the last answers in the next repository, without its policy and after the team', async () => {
  const f = terminal(['claude', 'codex', 'opencode'])
  const first = project(bare)
  const parts = ['', 'opencode:fixture/small', '', '', '']
  await f.talk(first, '3', 'none', '2,3', '3', ...parts, 'none', '', 'y', 'n')
  expect(f.policy(first)).not.toBeNull()

  const next = project(bare)
  const asked = await f.talk(next)
  expect(asked.out).toMatch(/3 {2}Alone .+ \(recommended\)/)
  expect(f.policy(next)).toBeNull()
  // Enter takes each proposal, and only the yes at the end gives another policy.
  const { code, out, err } = await f.talk(next, '', 'none', '', '', '', '', 'y', 'n')
  expect(code, out + err).toBe(0)
  expect(out).toContain('As in your last repository: easy tasks with opencode:fixture/small')
  expect(f.settings(next)).toMatchObject({
    ...{ 'run-client': 'codex', 'build-easy-client': 'opencode' },
    'build-easy-model': 'fixture/small',
  })
  expect(f.policy(next)?.id).not.toBe(f.policy(first)?.id)

  const team = project(bare)
  f.here(() =>
    writeTarget(team, 'shared', { approvals: 'spec-and-result', 'run-client': 'claude' }),
  )
  const { questions } = await f.look(team)
  expect(questions.map(({ name }: { name: string }) => name)).toEqual(['tasks', 'flow'])
})

it('keeps the page without a terminal and with --page, and gives the questions as data', async () => {
  const f = terminal()
  const repo = project()
  const before = f.everything(repo)
  const page = await f.call(repo, [])
  expect(page.out).toContain('For you to choose')
  const io = f.io(repo)
  const line = async () => {
    throw new Error('Nobody has to be asked.')
  }
  await run(['setup', '--page'], { ...io, line })
  expect(io.stdout.join('\n')).toBe(page.out)
  const report = await f.look(repo)
  const { schema: _, ...value } = report
  expect(matches(setupReport, value)).toBe(true)
  expect(report.questions.map(({ name }: { name: string }) => name)).toEqual([
    ...['work', 'client', 'tasks', 'recipes', 'flow'],
  ])
  const answers = ['work=alone', 'alone.walls=none', 'client=claude', 'tasks=github-milestone']
  const preview = (...more: string[]) =>
    f.call(repo, ['--apply', report.code, ...answers, ...more, '--preview', '--json'])
  const missing = await preview()
  expect(missing.code).toBe(3)
  expect(missing.out + missing.err).toContain('github-milestone needs milestone')
  const full = await preview('github-milestone.milestone=Version 1')
  expect(full.code, full.err).toBe(0)
  const { preview: planned } = JSON.parse(full.out)
  expect(planned.recipes).toEqual(['npm-updates', 'github-milestone'])
  expect(planned.policy.join('\n')).toContain('60k tokens')
  expect(f.everything(repo)).toEqual(before)
})

it('answers again after an answer that cannot apply, or when the person changes their mind', async () => {
  const f = terminal(['claude', 'codex'])
  const repo = project({ ...bare, 'TODO.md': '- [ ] Trim the titles\n' })
  const list = await f.talk(
    repo,
    '1',
    '1',
    '1',
    'markdown-list',
    '',
    '',
    '',
    '2',
    '1',
    '1',
    'none',
    '',
    'c',
  )
  expect(list.out).toContain('markdown-list needs file')
  expect(list.out.match(/1 of 4/g)).toHaveLength(3)
  expect(list.code).toBe(1)
  writeFileSync(join(repo, 'notes.md'), 'Another file changes nothing here.\n')
  expect(f.settings(repo)).toBeNull()
})

it('asks whose tasks count in a list that the code host does not have, before it works alone', async () => {
  const f = terminal(['claude'])
  const repo = project({ ...bare, 'TODO.md': '- [ ] Trim the titles\n' })
  const { code, questions } = await f.look(repo)
  const needs = (name: string) =>
    questions
      .find(({ name }: { name: string }) => name === 'tasks')
      ?.options.find(({ value }: { value: string }) => value === name)
      ?.needs?.map(({ name }: { name: string }) => name) ?? []
  expect([needs('markdown-list'), needs('github-issues')]).toEqual([['file', 'authors'], []])
  const before = f.everything(repo)
  const chosen = [
    'work=alone',
    'alone.walls=none',
    'tasks=markdown-list',
    'markdown-list.file=TODO.md',
  ]
  const refused = await f.call(repo, ['--apply', code, ...chosen, '--preview'])
  expect(refused.code).toBe(3)
  expect(refused.err).toContain('wl cannot know whose tasks count')
  expect(refused.err).toContain('Next: add markdown-list.authors=<names|anyone> to the choices.')
  expect(f.everything(repo)).toEqual(before)
  const answers = [...chosen, 'markdown-list.authors=anyone']
  const shown = await f.call(repo, ['--apply', code, ...answers, '--preview', '--json'])
  expect(shown.code, shown.err).toBe(0)
  expect(JSON.parse(shown.out).preview.policy.join('\n')).toContain('those of anybody')
  const done = await f.call(repo, ['--apply', code, ...answers])
  expect(done.code, done.err).toBe(0)
  expect(f.settings(repo)).toMatchObject({ 'queue-authors': 'anyone' })
})

it('names a missing key by its variable, and never says or keeps a value', async () => {
  const f = terminal(['claude'], { POSTHOG_HOST: 'https://analytics.example.invalid' })
  const repo = project({
    'package.json': '{"scripts":{"test":"node --test"},"dependencies":{"posthog-js":"1.0.0"}}\n',
  })
  const { code } = await f.look(repo)
  const args = ['--apply', code, 'work=spec', 'tasks=none', 'recipes=posthog-signups']
  const seen = JSON.parse((await f.call(repo, [...args, '--preview', '--json'])).out)
  expect(seen.preview.variables.map(({ name }: { name: string }) => name)).toEqual([
    'POSTHOG_PROJECT_ID',
    'POSTHOG_API_KEY',
  ])
  const { out } = await f.call(repo, args)
  expect(out).toMatch(/POSTHOG_API_KEY +a personal key that can read queries, for posthog-signups/)
  expect(out).not.toContain('POSTHOG_HOST')
  expect(out + JSON.stringify(f.settings(repo))).not.toContain('analytics.example.invalid')
})

it('warns before choosing full and saves just the flow', async () => {
  const f = terminal()
  const repo = project(bare)
  const { questions, code } = await f.look(repo)
  const flow = questions.filter(({ name }: { name: string }) => name === 'flow')
  expect(flow).toHaveLength(1)
  expect(flow[0].ask).toContain('several times more')
  const result = await f.call(repo, ['--apply', code, 'flow=full'])
  expect(result.code, result.out).toBe(0)
  expect(f.settings(repo)).toEqual({ flow: 'full' })
  expect((await f.look(repo)).questions).not.toContainEqual(
    expect.objectContaining({ name: 'flow' }),
  )
})

it('asks who builds and who reads only with several clients, and saves their choices', async () => {
  const f = terminal(['claude', 'codex', 'opencode'])
  const repo = project(bare)
  const { code, out, err, asked, left } = await f.talk(
    repo,
    '2',
    '1,2,3',
    '4',
    'codex',
    'opencode',
    'none',
    '',
    'y',
    'n',
  )
  expect(code, out + err).toBe(0)
  expect(left).toEqual([])
  expect(asked).toContain('Who builds?')
  expect(asked).toContain('Who reads the change?')
  expect(out).toContain('criteria, correctness and security')
  expect(out).not.toMatch(/(?:claude|codex|opencode) +\(recommended\)/)
  expect(out).toContain('repeated code')
  expect(f.settings(repo)).toMatchObject({
    'build-client': 'codex',
    'review-client': 'opencode',
  })
  const one = terminal()
  const simple = await one.talk(project(bare), '2', '1', '1', 'none', '', 'y', 'n')
  expect(simple.code, simple.out + simple.err).toBe(0)
  expect(simple.asked).not.toContain('Who builds?')
  expect(simple.out).not.toContain('Who builds and who reads')
})
