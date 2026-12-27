// What deserves a closer look in a build's change (#39), on real repositories.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { packageDependenciesDiffer } from '../../src/build/attention.js'
import { run } from '../../src/cli/run.js'
import { specPath } from '../../src/workspace/paths.js'
import { titleTests } from '../helpers/flow.js'
import { memoryIo } from '../helpers/io.js'
import { repeatFixture, tempDir, tempRepo, WITHOUT_TRIAL } from '../helpers/temp.js'

const SLUG = 'collapse-title-spaces'
const PACKAGE = (extra: Record<string, unknown> = {}) =>
  `${JSON.stringify({ name: 'fixture', scripts: { test: 'node --test' }, ...extra }, null, 2)}\n`
const SPEC = `---
slug: ${SLUG}
type: fix
status: draft
---
# Collapse repeated spaces in titles

## Goal
Titles never contain repeated spaces.

## Context
\`title()\` in \`titles.js\` trims titles but keeps inner spaces, and \`lib/mdx.js\` reads them.

## Acceptance criteria
- [ ] 'a  b' becomes 'a b' — checked by test "collapses spaces"

## Checks
npm test
`

async function prepareBuild() {
  const repo = tempRepo({
    '.wholeloop/config.json': JSON.stringify({
      worktrees: 'off',
      ...WITHOUT_TRIAL,
      checks: [{ name: 'test', command: 'node titles.test.js' }],
    }),
    'package.json': PACKAGE(),
    'package-lock.json': '{ "lockfileVersion": 3 }\n',
    'titles.js': 'module.exports = (value) => value.trim()\n',
    'titles.test.js': titleTests(),
    'old.js': 'module.exports = 1\n',
  })
  const store = tempDir()
  const io = () => memoryIo(repo, { ...process.env, WHOLELOOP_HOME: store })
  await run(['plan', 'start', SLUG, '--type', 'fix', 'Collapse spaces in titles'], io())
  writeFileSync(specPath(repo, SLUG), SPEC)
  expect(await run(['plan', 'approve', SLUG], io())).toBe(0)
  expect(await run(['build', 'start', SLUG], io())).toBe(0)
  writeFileSync(
    join(repo, 'titles.test.js'),
    titleTests("test('collapses spaces', () => assert.equal(title('a  b'), 'a b'))"),
  )
  writeFileSync(
    join(repo, 'titles.js'),
    "module.exports = (value) => value.trim().replace(/ +/g, ' ')\n",
  )
  const finish = async () => {
    expect(await run(['check', '--for', SLUG], io())).toBe(0)
    const text = io()
    await run(['build', 'finish', SLUG], text)
    const json = io()
    await run(['build', 'finish', SLUG, '--json'], json)
    return { text: text.stdout.join('\n'), json: JSON.parse(json.stdout.join('')) }
  }
  return { repo, store, finish }
}

const build = repeatFixture(prepareBuild, ({ repo, store }) => [repo, store])

describe('worth a look', () => {
  it('stays silent for a change inside the spec', async () => {
    const { finish } = await build()
    const { text, json } = await finish()
    expect(text).not.toContain('Worth a look')
    expect(json.attention).toEqual([])
  })

  it('lists deletions, dependencies, lockfiles, tooling and unmentioned files, in finish and --json', async () => {
    const { repo, finish } = await build()
    rmSync(join(repo, 'old.js'))
    writeFileSync(join(repo, 'package.json'), PACKAGE({ dependencies: { 'left-pad': '1.3.0' } }))
    writeFileSync(join(repo, 'package-lock.json'), '{ "lockfileVersion": 3, "packages": {} }\n')
    mkdirSync(join(repo, '.github', 'workflows'), { recursive: true })
    writeFileSync(join(repo, '.github', 'workflows', 'ci.yml'), 'on: push\n')
    mkdirSync(join(repo, 'src'))
    writeFileSync(join(repo, 'src', 'other.js'), 'module.exports = 2\n')
    mkdirSync(join(repo, 'test'))
    writeFileSync(join(repo, 'test', 'helper.js'), 'module.exports = 3\n')
    const { text, json } = await finish()
    expect(text).toContain('  .github/workflows/ci.yml: it is the pipeline of the code host\n')
    expect(text).toContain(
      [
        'Worth a look:',
        '  old.js: deleted',
        '  package-lock.json: a lockfile changed',
        '  package.json: dependencies changed',
        '  src/other.js: not mentioned in the spec',
      ].join('\n'),
    )
    expect(json.attention).toEqual([
      { path: '.github/workflows/ci.yml', reason: 'CI, build or tooling configuration changed' },
      { path: 'old.js', reason: 'deleted' },
      { path: 'package-lock.json', reason: 'a lockfile changed' },
      { path: 'package.json', reason: 'dependencies changed' },
      { path: 'src/other.js', reason: 'not mentioned in the spec' },
    ])
  })

  it('leaves alone a new helper that a file of the spec imports, and one below a folder it names', async () => {
    const { repo, finish } = await build()
    mkdirSync(join(repo, 'shared'))
    writeFileSync(
      join(repo, 'shared', 'collapse.js'),
      "module.exports = (v) => v.replace(/ +/g, ' ')\n",
    )
    writeFileSync(
      join(repo, 'titles.js'),
      "const collapse = require('./shared/collapse.js')\nmodule.exports = (value) => collapse(value.trim())\n",
    )
    mkdirSync(join(repo, 'lib', 'utils'), { recursive: true })
    writeFileSync(join(repo, 'lib', 'mdx.js'), 'module.exports = 1\n')
    writeFileSync(join(repo, 'lib', 'utils', 'format.js'), 'module.exports = 2\n')
    mkdirSync(join(repo, 'other'))
    writeFileSync(join(repo, 'other', 'unrelated.js'), 'module.exports = 3\n')
    const { json } = await finish()
    expect(json.attention).toEqual([
      { path: 'other/unrelated.js', reason: 'not mentioned in the spec' },
    ])
  })

  it('leaves a package.json alone when only its scripts change', async () => {
    const { repo, finish } = await build()
    writeFileSync(
      join(repo, 'package.json'),
      PACKAGE({ scripts: { test: 'node --test', lint: 'node --check titles.js' } }),
    )
    expect((await finish()).json.attention).toEqual([])
  })
})

describe('package dependencies', () => {
  it.each([
    [
      'the same dependencies',
      '{"dependencies":{"a":"1"}}',
      '{"dependencies":{"a":"1"},"x":1}',
      false,
    ],
    ['a new dependency', '{}', '{"devDependencies":{"a":"1"}}', true],
    ['a changed version', '{"dependencies":{"a":"1"}}', '{"dependencies":{"a":"2"}}', true],
    ['a new override', '{}', '{"overrides":{"a":"1"}}', true],
    ['a new file without dependencies', null, '{"name":"x"}', false],
    ['unreadable JSON', '{}', '{', true],
  ])('%s', (_name, before, after, differs) => {
    expect(packageDependenciesDiffer(before, after)).toBe(differs)
  })
})
