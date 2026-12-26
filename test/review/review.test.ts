// A teammate's fixture pull request can be reviewed without a wholeloop plan or a host write.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { expect, it } from 'vitest'
import { writeExecutable } from '../../measure/smoke/executable.js'
import { configureFactory } from '../../measure/smoke/factory.js'
import { prepareFixture } from '../../measure/smoke/fixture.js'
import { run } from '../../src/cli/run.js'
import { readReviews } from '../../src/state/reviews.js'
import { refusedElsewhere } from '../helpers/elsewhere.js'
import { memoryIo } from '../helpers/io.js'
import { tempDir } from '../helpers/temp.js'

it('pins number, URL and branch reviews, records findings and only posts on explicit terminal request', async () => {
  const f = prepareFixture(
    process.cwd(),
    tempDir(),
    'opencode',
    undefined,
    join(process.cwd(), 'dist/wl.mjs'),
  )
  const bin = tempDir()
  writeExecutable(join(bin, 'ps'), '#!/bin/sh\nprintf "1 login\\n"\n')
  f.env.PATH = `${bin}${delimiter}${f.env.PATH}`
  const gh = (...args: string[]) =>
    execFileSync('gh', args, { cwd: f.project, env: f.env, encoding: 'utf8' }).trim()
  const invoke = async (args: string[], env: NodeJS.ProcessEnv = {}) => {
    const io = memoryIo(f.project, { ...f.env, ...env })
    const code = await run([...args, '--json'], io)
    return { code, result: JSON.parse(io.stdout.join('')) }
  }
  mkdirSync(join(f.project, '.github'), { recursive: true })
  writeFileSync(
    join(f.project, '.github/review-checklist.md'),
    '# Review checklist\nCheck edge cases.\n',
  )
  writeFileSync(join(f.project, '.github/CODEOWNERS'), '* @team\n')
  mkdirSync(join(f.project, '.agents/skills/team-review'), { recursive: true })
  writeFileSync(
    join(f.project, '.agents/skills/team-review/SKILL.md'),
    '---\nname: team-review\ndescription: Review pull requests for correctness.\n---\nCheck edge cases.\n',
  )
  await configureFactory(f)
  const base = f.head()
  f.git('switch', '-c', 'teammate-change')
  writeFileSync(
    join(f.project, 'titles.js'),
    'module.exports = (v) => v.trim().replace(/ +/g, " ")\n',
  )
  f.git('add', 'titles.js')
  f.git('commit', '-m', 'fix: collapse repeated spaces')
  const head = f.git('rev-parse', 'HEAD')
  const body = join(tempDir(), 'body.md')
  writeFileSync(
    body,
    'Collapse repeated spaces.\n\nCloses #31\nRefs https://github.com/example/fixture/issues/32\n',
  )
  const url = gh(
    'pr',
    'create',
    '--head',
    'teammate-change',
    '--base',
    'main',
    '--title',
    'Tidy titles',
    '--body-file',
    body,
  )
  const request = f.pullRequests()[0]
  if (!request) throw new Error('No fixture pull request.')
  const started = await invoke(['review', 'start', String(request.number)])
  expect(started.code, JSON.stringify(started.result)).toBe(0)
  const first = started.result.review
  expect(first).toMatchObject({
    head,
    base,
    url,
    intent: 'Pull request description and linked tracker item(s) as intent.',
  })
  expect(started.result.rules.map(({ file }: { file: string }) => file)).toEqual(
    expect.arrayContaining([
      '.github/review-checklist.md',
      '.github/CODEOWNERS',
      '.agents/skills/team-review/SKILL.md',
    ]),
  )
  expect(readFileSync(join(first.folder, 'change.diff'), 'utf8')).toContain('module.exports = (v)')
  expect(readFileSync(join(first.folder, 'description.md'), 'utf8')).toContain(
    'Collapse repeated spaces in task titles',
  )
  expect(readFileSync(join(first.folder, 'description.md'), 'utf8')).toContain(
    'Normalize empty task titles',
  )
  expect(f.git('rev-parse', 'HEAD')).toBe(head)
  const note = 'Empty titles still return an empty string.'
  expect(
    (
      await invoke([
        'review',
        'finding',
        first.id,
        '--file',
        'other.js',
        '--line',
        '1',
        '--note',
        note,
      ])
    ).code,
  ).toBe(3)
  expect(
    (
      await invoke([
        'review',
        'finding',
        first.id,
        '--file',
        'titles.js',
        '--line',
        '1',
        '--note',
        note,
      ])
    ).code,
  ).toBe(0)
  expect((await invoke(['review', 'finish', first.id])).result).toMatchObject({
    review: { findings: [{ file: 'titles.js', line: 1, note }], finished: expect.any(String) },
    next: expect.stringContaining('--post'),
  })
  const posted = `${f.env.WL_SMOKE_PR}.review-comments`
  expect(existsSync(posted)).toBe(false)
  expect(
    (
      await invoke(['review', 'finish', first.id, '--post'], {
        OPENCODE_SESSION_ID: 'fixture-parent',
      })
    ).code,
  ).toBe(3)
  expect(existsSync(posted)).toBe(false)
  await refusedElsewhere('review/command 1', ['review', 'finish', first.id, '--post'], {
    ...{ cwd: f.project, env: f.env },
  })
  expect(existsSync(posted)).toBe(false)
  expect((await invoke(['review', 'finish', first.id, '--post'])).code).toBe(0)
  expect(readFileSync(posted, 'utf8')).toContain(`- titles.js:1 — ${note}`)
  expect((await invoke(['review', 'finish', first.id, '--post'])).code).toBe(0)
  expect(readFileSync(posted, 'utf8').match(/Findings: 1/g)).toHaveLength(1)

  writeFileSync(
    join(f.project, 'titles.js'),
    'module.exports = (v) => v.trim().replace(/ +/g, " ") || "Untitled"\n',
  )
  f.git('add', 'titles.js')
  f.git('commit', '-m', 'fix: handle blank titles')
  const next = f.git('rev-parse', 'HEAD')
  gh('pr', 'edit', String(request.number), '--body-file', body)
  f.env.WL_SMOKE_FEEDBACK = join(tempDir(), 'feedback.json')
  writeFileSync(
    f.env.WL_SMOKE_FEEDBACK,
    JSON.stringify({
      comments: [
        {
          id: 'answer-1',
          author: { login: 'teammate' },
          body: 'Added the Untitled fallback.',
          createdAt: new Date().toISOString(),
        },
      ],
    }),
  )
  const second = (await invoke(['review', 'start', url])).result.review
  expect(second).toMatchObject({
    head: next,
    base: head,
    previous: first.id,
    answers: [expect.objectContaining({ body: 'Added the Untitled fallback.' })],
  })
  expect(readFileSync(join(second.folder, 'change.diff'), 'utf8')).toContain(
    '+module.exports = (v) => v.trim().replace(/ +/g, " ") || "Untitled"',
  )
  expect(readFileSync(join(second.folder, 'commits.txt'), 'utf8')).toContain('handle blank titles')
  expect(readFileSync(join(second.folder, 'commits.txt'), 'utf8')).not.toContain(
    'collapse repeated spaces',
  )
  expect(readFileSync(join(second.folder, 'description.md'), 'utf8')).toContain(note)
  expect(readFileSync(join(second.folder, 'description.md'), 'utf8')).toContain(
    'Added the Untitled fallback.',
  )
  f.git('switch', '-c', 'local-change', 'main')
  writeFileSync(join(f.project, 'titles.js'), 'module.exports = (v) => v.toLowerCase()\n')
  f.git('add', 'titles.js')
  f.git('commit', '-m', 'fix: lower case')
  const branch = (await invoke(['review', 'start', 'local-change'])).result.review
  expect(branch).toMatchObject({
    url: null,
    target: 'branch:local-change',
    base,
    head: f.git('rev-parse', 'HEAD'),
  })
  expect(readReviews(f.store, f.project)).toHaveLength(3)
})
