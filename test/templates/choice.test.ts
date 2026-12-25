// Who decides the shape of each document, and how a person sees and changes it (#468).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { person } from '../helpers/own-folder.js'
import { run as sh, tempDir, tempRepo } from '../helpers/temp.js'

const DOCUMENT = {
  spec: ['spec-template', '## Goal\n## Acceptance criteria\n## Checks\n'],
  prd: ['prd-template', '## Problem\n## Goal\n## Acceptance\n## Slices\n'],
  'pull-request': ['pr-template', '## Why\n'],
  issue: ['issue-template', '## Acceptance criteria\n'],
  signal: ['signal-template', '## Acceptance criteria\n'],
} as const
type Name = keyof typeof DOCUMENT
const HOSTS = {
  github: ['.github/pull_request_template.md', 'https://github.com/example/fixture.git'],
  gitlab: ['.gitlab/merge_request_templates/Default.md', 'https://gitlab.com/example/fixture.git'],
} as const

/** A repository where the given layers chose a template, each with a name of its own. */
async function chosen(document: Name, layers: readonly string[], host: keyof typeof HOSTS) {
  const [key, text] = DOCUMENT[document]
  const [place, origin] = HOSTS[host]
  const who = person()
  const files: Record<string, string> = { 'README.md': '# Fixture\n' }
  for (const layer of ['shared', 'project']) files[`docs/${layer}.md`] = text
  if (layers.includes('found')) files[place] = '## Found\n'
  const repo = tempRepo(files)
  sh(repo, 'git', ['remote', 'add', 'origin', origin])
  const mine = join(tempDir(), 'mine.md')
  writeFileSync(mine, text)
  if (layers.includes('user')) await who.wl(repo, 'config', 'set', key, mine, '--user')
  if (layers.includes('project')) await who.wl(repo, 'config', 'set', key, 'docs/project.md')
  if (layers.includes('shared'))
    await who.wl(repo, 'config', 'set', key, 'docs/shared.md', '--shared')
  const { source, file } = JSON.parse(await who.wl(repo, 'template', document, '--json'))
  return [source, file === mine ? 'mine.md' : file]
}

describe('the template in force', () => {
  const every = ['spec', 'prd', 'pull-request', 'issue', 'signal'] as const
  it.each(
    every.flatMap((document) =>
      (
        [
          [
            ['user', 'project', 'shared'],
            ['shared', 'docs/shared.md'],
          ],
          [
            ['user', 'project'],
            ['project', 'docs/project.md'],
          ],
          [['user'], ['user', 'mine.md']],
          [[], ['built-in', undefined]],
        ] as const
      ).map(([layers, expected]) => [document, layers, expected] as const),
    ),
  )('%s with %j', async (document, layers, expected) => {
    expect(await chosen(document, layers, 'github')).toEqual(expected)
  })

  it.each(['github', 'gitlab'] as const)(
    'puts what %s reads before a personal one',
    async (host) => {
      const found = ['repository', HOSTS[host][0]]
      expect(await chosen('pull-request', ['user', 'project', 'found'], host)).toEqual(found)
      expect(await chosen('pull-request', ['found', 'shared'], host)).toEqual([
        'shared',
        'docs/shared.md',
      ])
    },
  )
})

function workspace(files: Record<string, string> = {}) {
  const who = person()
  const repo = tempRepo({ 'README.md': '# Fixture\n', ...files })
  const invoke = async (...args: string[]) => {
    const io = who.io(repo)
    const code = await run(args, io)
    return { code, out: io.stdout.join('\n'), err: io.stderr.join('\n') }
  }
  return { who, repo, invoke }
}

it('refuses a file that is missing, lacks a section or is not in every clone', async () => {
  const { repo, invoke } = workspace({ 'docs/spec.md': '## Goal\n## Checks\n' })
  const outside = join(tempDir(), 'spec.md')
  writeFileSync(outside, DOCUMENT.spec[1])
  const set = (...args: string[]) => invoke('config', 'set', 'spec-template', ...args)
  for (const [args, problem] of [
    [['docs/none.md'], 'template docs/none.md cannot be used: it is missing or cannot be read.'],
    [['docs/spec.md'], 'cannot be used: it has no ## Acceptance criteria, which wl reads.'],
    [[outside, '--shared'], 'is outside the repository, so it would not work for anyone else.'],
  ] as const) {
    const refused = await set(...args)
    expect(refused.code).toBe(3)
    expect(refused.err).toContain(problem)
  }
  expect((await set(outside)).code).toBe(0)
  // A path is written from where the person is, and kept from the root of the repository.
  mkdirSync(join(repo, 'docs', 'deep'))
  writeFileSync(join(repo, 'docs', 'good.md'), DOCUMENT.spec[1])
  expect((await set(join(repo, 'docs', 'good.md'), '--shared')).code).toBe(0)
  const config = JSON.parse(readFileSync(join(repo, '.wholeloop', 'config.json'), 'utf8'))
  expect(config['spec-template']).toBe('docs/good.md')
})

it.each(['spec', 'prd', 'pull-request', 'issue', 'signal'] as const)(
  'prints a built-in %s template that can be saved and chosen as it is',
  async (document) => {
    const { repo, invoke } = workspace()
    const { out } = await invoke('template', document, '--default')
    writeFileSync(join(repo, 'mine.md'), `${out}\n`)
    const kept = await invoke('config', 'set', DOCUMENT[document][0], 'mine.md')
    expect(kept.code, kept.err).toBe(0)
    expect((await invoke('template', document)).out).toBe(
      `Template: mine.md (yours, for this repository)\n\n${out}`,
    )
  },
)

it('proposes the files that say they are templates, and applies none', async () => {
  const { invoke } = workspace({
    'docs/templates/spec.md': DOCUMENT.spec[1],
    'docs/prd-template.md': '## Problem\n',
    'docs/spec-reader.md': '# Not a template\n',
  })
  const { out } = await invoke('config', 'detect')
  expect(out).toContain(
    'spec template: docs/templates/spec.md. Use wl config set spec-template docs/templates/spec.md to follow it.',
  )
  expect(out).toContain('prd template: docs/prd-template.md, but it has no ## Goal')
  expect(out).not.toContain('spec-reader')
  expect((await invoke('template', 'spec')).out).toMatch(/^Template: built-in\n/)
  await invoke('config', 'set', 'spec-template', 'docs/templates/spec.md')
  expect((await invoke('config', 'detect')).out).not.toContain('spec template:')
})
