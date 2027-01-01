// A number of npm is used for ever, so everything that stops a version is tried before there is one (#787).
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { writeExecutable } from '../../measure/smoke/executable.js'
import { CHECKS, channelOf, release, releaseProblems } from '../../scripts/release.mjs'
import { workflowProblems } from '../../scripts/workflows.mjs'
import { tempDir } from '../helpers/temp.js'

const green = CHECKS.map((name) => ({
  ...{ name, conclusion: 'success', started_at: '2027-03-01T09:00:00Z' },
}))
const GOOD = {
  ...{ tag: 'v0.2.0', version: '0.2.0', inMain: true, runs: green, changelog: [] },
  date: '2027-03-01',
}

it.each<[string, Partial<Parameters<typeof releaseProblems>[0]>, string[]]>([
  ['a version with everything green', {}, []],
  [
    'a candidate without its day',
    { tag: 'v0.2.0-next.1', version: '0.2.0-next.1', date: undefined },
    [],
  ],
  [
    'a branch',
    { tag: 'main' },
    ['main is not the tag of a version, such as v0.2.0 or v0.2.0-next.1.'],
  ],
  ['another number', { version: '0.1.0' }, ['The tag is v0.2.0, and package.json is 0.1.0.']],
  ['a commit of a branch', { inMain: false }, ['The commit of v0.2.0 is not in main.']],
  [
    'a check that is missing',
    { runs: green.slice(1) },
    [`${CHECKS[0]} is missing on this commit.`],
  ],
  [
    'a check that failed after it had passed',
    {
      runs: [
        { name: 'later', conclusion: 'failure', started_at: '2027-03-01T10:00:00Z' },
        ...green,
      ],
    },
    ['later ended with failure on this commit.'],
  ],
  [
    'a check that passed the second time',
    {
      runs: [
        { name: 'later', conclusion: 'failure', started_at: '2027-03-01T08:00:00Z' },
        ...green,
      ],
    },
    [],
  ],
  [
    'notes without a day',
    { date: undefined },
    ['The part of 0.2.0 in CHANGELOG.md has no date. Write the day that it is published.'],
  ],
  ['notes that are wrong', { changelog: ['It says nothing.'] }, ['It says nothing.']],
])('says what stops %s', (_name, change, problems) => {
  expect(releaseProblems({ ...GOOD, ...change })).toEqual(problems)
})

it('gives a candidate only to whoever asks for it', () => {
  expect(['0.2.0', '0.2.0-next.1'].map(channelOf)).toEqual(['latest', 'next'])
})

it('asks for the checks that the pipeline has', () => {
  const text = readFileSync('.github/workflows/check.yml', 'utf8')
  const row = (name: string) =>
    new RegExp(`^ +${name}: \\[(.+)\\]$`, 'm').exec(text)?.[1]?.split(', ') ?? []
  const gates = row('os').flatMap((os) =>
    row('node').map((node) => `gate (${os}, ${node.replaceAll('"', '')})`),
  )
  const jobs = [...text.matchAll(/^ {2}(\w+):$/gm)]
    .map(([, name]) => name)
    .filter((name) => name !== 'gate')
  const known = ['push', 'pull_request']
  expect(
    [...gates, ...jobs.filter((name) => !known.includes(name ?? '')), 'subjects'].sort(),
  ).toEqual([...CHECKS].sort())
})

describe('in a repository', () => {
  /** One with a version in main and another commit that is not there, and a code host that answers. */
  function repository() {
    const [root, bin] = [join(tempDir(), 'repo'), join(tempDir(), 'bin')]
    for (const folder of [root, bin]) mkdirSync(folder, { recursive: true })
    for (const name of ['package.json', 'package-lock.json']) cpSync(name, join(root, name))
    const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string }
    writeFileSync(
      join(root, 'CHANGELOG.md'),
      `# Changelog\n\n## ${version} (2027-03-01)\n\n### New\n\n- The first one.\n`,
    )
    writeExecutable(join(bin, 'gh'), `#!/bin/sh\ncat "${join(bin, 'answer.json')}"\n`)
    const says = (runs: readonly object[]) =>
      writeFileSync(join(bin, 'answer.json'), JSON.stringify([{ check_runs: runs }]))
    says(green)
    const env = { ...process.env, PATH: [bin, process.env.PATH].join(delimiter), GITHUB_OUTPUT: '' }
    const git = (...args: string[]) =>
      execFileSync(
        'git',
        ['-c', 'user.name=Ada', '-c', 'user.email=ada@example.invalid', ...args],
        {
          ...{ cwd: root, encoding: 'utf8', stdio: 'pipe' },
        },
      )
    git('init', '--quiet', '--initial-branch=main')
    git('add', '-A')
    git('commit', '--quiet', '-m', 'chore: start')
    git('update-ref', 'refs/remotes/origin/main', 'HEAD')
    return { root, env, git, says, version }
  }

  it('goes on with a tag of main whose checks passed, and a rehearsal needs no tag', () => {
    const { root, env, git, version } = repository()
    expect(release(root, ['allowed'], { ...env, WHOLELOOP_REHEARSAL: 'yes' })).toContain(
      `would publish wholeloop ${version} in latest.`,
    )
    git('tag', `v${version}`)
    expect(release(root, ['allowed', `v${version}`], env)).toBe(
      `v${version} can be published as wholeloop ${version} in latest.`,
    )
  })

  it('stops a tag on a commit that main does not have, or whose checks did not end', () => {
    const { root, env, git, says, version } = repository()
    git('commit', '--quiet', '--allow-empty', '-m', 'chore: go on apart')
    git('tag', `v${version}`)
    says(green.map((run) => ({ ...run, conclusion: run.name === 'later' ? null : 'success' })))
    expect(() => release(root, ['allowed', `v${version}`], env)).toThrow(
      `Nothing is published.\n- The commit of v${version} is not in main.\n- later ended with nothing yet on this commit.`,
    )
  })

  it('tells the file that was tried from another one, and says its checksum in the notes', () => {
    const { root, env } = repository()
    const file = join(root, 'wholeloop.tgz')
    writeFileSync(file, 'one')
    const sum = createHash('sha256').update('one').digest('hex')
    expect(release(root, ['same', file, sum], env)).toContain('is the file that was tried.')
    expect(() => release(root, ['same', file, 'other'], env)).toThrow(
      'and what was tried is other.',
    )
    release(root, ['notes', join(root, 'notes.md'), sum], env)
    expect(readFileSync(join(root, 'notes.md'), 'utf8')).toMatch(
      new RegExp(`The first one\\.[\\s\\S]*\`${sum}\``),
    )
  })
})

it('lets only this workflow write, started by a tag and never by the code of somebody else', () => {
  const text = readFileSync('.github/workflows/publish.yml', 'utf8')
  const WRITES = 'asks for permission to write in the code.'
  expect(workflowProblems('publish.yml', text)).toEqual([])
  for (const [file, changed] of [
    ['other.yml', text],
    ['publish.yml', text.replace('  workflow_dispatch:', '  schedule:')],
    ['publish.yml', text.replace('    tags: ["v*"]', '    branches: [main]')],
    ['publish.yml', text.replace('  contents: read\n\njobs', '  contents: write\n\njobs')],
  ] as const)
    expect(workflowProblems(file, changed)).toContain(`${file} ${WRITES}`)
  expect(
    workflowProblems('publish.yml', text.replace('  workflow_dispatch:', '  pull_request:')),
  ).toContain(`publish.yml ${WRITES}`)
  // Nothing that is installed can run in a job that can publish.
  expect(text.match(/npm (?:ci|install).*/g)).toEqual(['npm ci --ignore-scripts'])
  expect(text).not.toMatch(/\bsecrets\b/)
})
