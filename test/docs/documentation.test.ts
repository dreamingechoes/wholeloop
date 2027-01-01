// The CLI registry and extension declarations are authoritative; generated docs cannot drift.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import {
  brokenLinks,
  commandDocument,
  commandPage,
  documentationProblems,
  extensionDocument,
  formLinks,
  settingProblems,
  skillProblems,
  stabilityDocument,
  stabilityProblems,
} from '../../scripts/documentation.mjs'
import { INDEX, LIST, pageDocument } from '../../scripts/pages.mjs'
import {
  DESCRIBED,
  DESCRIBED_SETTINGS,
  EXPERIMENTAL_OPTIONS,
  MOMENTS,
  STABILITY,
  typedSkills,
} from '../../src/cli/described.js'
import { eventSchema } from '../../src/contracts/events.js'
import { tempDir } from '../helpers/temp.js'

it('keeps the published documentation and every local link current', () => {
  expect(documentationProblems(process.cwd(), DESCRIBED, MOMENTS)).toEqual([])
})

it('reports stale commands and interfaces and missing relative anchors', () => {
  const root = tempDir()
  for (const dir of ['docs/reference/commands', 'docs/extending', 'schemas', 'src/install'])
    mkdirSync(join(root, dir), { recursive: true })
  const form = {
    name: '',
    usage: 'wl sample',
    does: 'Try it.',
    lines: ['wl sample'],
    explained: [],
  }
  const commands = { sample: { summary: 'A sample command', forms: [form] } }
  const moments = [{ title: 'Try it', commands: ['sample'] }]
  const template =
    '<!-- generated: adapter -->\n<!-- end: adapter -->\n<!-- generated: recipe -->\n<!-- end: recipe -->\n'
  const adapter = 'export interface Adapter { id: string }\n'
  const recipe = '{"type":"object"}\n'
  writeFileSync(join(root, 'src/install/adapter.ts'), adapter)
  writeFileSync(join(root, 'schemas/recipe@1.json'), recipe)
  writeFileSync(
    join(root, LIST),
    '# Pages\n\n## Reference\n\n## Extending\n\n- [Concepts](concepts.md)\n- [Commands](reference/commands.md)\n- [Skills](reference/skills.md)\n- [Contracts](reference/contracts.md)\n- [Interfaces](reference/interfaces.md)\n',
  )
  writeFileSync(join(root, 'CONTRIBUTING.md'), '# Contributing\n')
  // The list of commands also has the order of their pages, so it is there before any link is written.
  writeFileSync(join(root, 'docs/reference/commands.md'), commandDocument(commands, moments))
  const page = (path: string, text: string) =>
    writeFileSync(join(root, path), pageDocument(root, path, text))
  page(LIST, readFileSync(join(root, LIST), 'utf8'))
  page(INDEX, '# Documentation\n')
  page('docs/reference/commands.md', commandDocument(commands, moments))
  page('docs/reference/skills.md', '# Skills\n')
  page('docs/reference/contracts.md', '# Contracts\n')
  page(
    'docs/reference/commands/sample.md',
    commandPage('sample', commands.sample).replaceAll('…', 'Its text.'),
  )
  page('docs/reference/interfaces.md', extensionDocument(template, adapter, recipe))
  page('docs/concepts.md', '# Glossary\n\n## Run\n\n## Run\n')
  const readme =
    '[Run](docs/concepts.md#run)\n[Duplicate](docs/concepts.md#run-1)\n```md\n[Example](missing.md)\n```\n'
  writeFileSync(join(root, 'README.md'), readme)
  expect(documentationProblems(root, commands, moments)).toEqual([])
  expect(brokenLinks(root, 'README.md', '[X](docs/concepts.md#missing)\n[Y](missing.md)')).toEqual([
    'README.md: docs/concepts.md#missing',
    'README.md: missing.md',
  ])
  writeFileSync(join(root, 'src/install/adapter.ts'), `${adapter}export interface New {}\n`)
  expect(documentationProblems(root, commands, moments)).toEqual([
    'docs/reference/interfaces.md is stale; run npm run docs.',
  ])
  writeFileSync(join(root, 'src/install/adapter.ts'), adapter)
  writeFileSync(join(root, 'schemas/recipe@1.json'), '{"type":"string"}\n')
  expect(documentationProblems(root, commands, moments)).toEqual([
    'docs/reference/interfaces.md is stale; run npm run docs.',
  ])
  writeFileSync(join(root, 'README.md'), `${readme}[Unknown](docs/concepts.md#missing)\n`)
  expect(
    documentationProblems(root, { ...commands, another: { summary: 'New', forms: [form] } }, [
      { title: 'Try it', commands: ['sample', 'another'] },
    ]),
  ).toEqual([
    'docs/reference/commands.md is stale; run npm run docs.',
    'docs/reference/commands/another.md is stale; run npm run docs.',
    'docs/reference/interfaces.md is stale; run npm run docs.',
    'README.md: docs/concepts.md#missing',
  ])
})

const OURS = 'https://github.com/dreamingechoes/wholeloop'
it.each([
  ['a relative address, which has no folder there', '[a](SECURITY.md)', 'SECURITY.md'],
  ['a file that is not there', `[a](${OURS}/blob/main/LOST.md)`, `${OURS}/blob/main/LOST.md`],
  [
    'a part that is not there',
    `see ${OURS}/blob/main/SECURITY.md#lost.`,
    `${OURS}/blob/main/SECURITY.md#lost`,
  ],
  ['another branch', `url: ${OURS}/blob/old/SECURITY.md`, `${OURS}/blob/old/SECURITY.md`],
  ['a page of the host that is not ours', `url: ${OURS}/wiki`, `${OURS}/wiki`],
])('finds in a form %s', (_, text, address) => {
  const root = tempDir()
  writeFileSync(join(root, 'SECURITY.md'), '# Security\n\n## Report\n')
  expect(formLinks(root, 'problem.yml', text)).toEqual([`problem.yml: ${address}`])
})

it('follows the addresses of a form that lead somewhere', () => {
  const root = tempDir()
  writeFileSync(join(root, 'SECURITY.md'), '# Security\n\n## Report\n')
  const text = [
    `[a](${OURS}/blob/main/SECURITY.md#report) and ${OURS}/blob/main/SECURITY.md.`,
    `url: ${OURS}/issues/new/choose`,
    `url: ${OURS}/security/policy`,
    '[b](https://example.com/LOST.md)',
  ]
  expect(formLinks(root, 'problem.yml', text.join('\n'))).toEqual([])
})

it('looks at the forms of the repository, and not only at its pages', () => {
  const problem = `.github/ISSUE_TEMPLATE/problem.yml`
  const text = readFileSync(problem, 'utf8')
  expect(text).toContain(`${OURS}/blob/main/SECURITY.md`)
  const root = tempDir()
  for (const folder of ['docs', 'schemas', 'src/install', '.github/ISSUE_TEMPLATE'])
    mkdirSync(join(root, folder), { recursive: true })
  writeFileSync(join(root, LIST), '# Pages\n')
  mkdirSync(join(root, 'docs/reference'))
  writeFileSync(
    join(root, 'docs/reference/interfaces.md'),
    '<!-- generated: adapter -->\n<!-- end: adapter -->\n<!-- generated: recipe -->\n<!-- end: recipe -->\n',
  )
  writeFileSync(join(root, 'src/install/adapter.ts'), '')
  writeFileSync(join(root, 'schemas/recipe@1.json'), '{}')
  writeFileSync(join(root, problem), text)
  expect(documentationProblems(root, {}, [])).toContain(`${problem}: ${OURS}/blob/main/SECURITY.md`)
})

it('explains every setting as the code has it, in one page', () => {
  expect(settingProblems(process.cwd(), DESCRIBED_SETTINGS)).toEqual([])
})

/** Everything that somebody can depend on, from where each thing is. */
const there = {
  commands: Object.keys(DESCRIBED),
  settings: Object.keys(DESCRIBED_SETTINGS),
  skills: readdirSync('skills'),
  schemas: readdirSync('schemas').map((file) => file.replace(/\.json$/, '')),
  events: eventSchema.anyOf.map(({ properties }) => properties.type.const),
  recipes: readdirSync('recipes'),
  conventions: readdirSync('conventions'),
}

it('says the class of everything that a person can depend on, in one page', () => {
  expect(stabilityProblems(STABILITY, there)).toEqual([])
  const path = 'docs/reference/stability.md'
  const page = readFileSync(path, 'utf8')
  const now = pageDocument(
    process.cwd(),
    path,
    stabilityDocument(page, STABILITY, EXPERIMENTAL_OPTIONS),
  )
  expect(page === now || `${path} is stale; run npm run docs.`).toBe(true)
  for (const names of Object.values(there)) for (const name of names) expect(page).toContain(name)
  const grant = DESCRIBED.policy?.forms[0]?.explained ?? []
  for (const name of EXPERIMENTAL_OPTIONS['wl policy grant'] ?? [])
    expect(grant.find(({ key }) => key === name)?.text).toMatch(/ Experimental\.$/)
})

it('finds what has no class, two of them, or one and does not exist', () => {
  const { skills, ...rest } = STABILITY
  const given = (...names: string[]) => ({
    ...rest,
    skills: { provisional: names, experimental: ['wl-plan'] },
  })
  const only = { ...there, skills: ['wl-plan', 'wl-build'] }
  expect(skills.provisional).toContain('wl-plan')
  expect(stabilityProblems(given('wl-build'), only)).toEqual([])
  const needs = (name: string) => `skills: ${name} needs one class in src/contracts/stability.ts.`
  expect(stabilityProblems(given(), only)).toEqual([needs('wl-build')])
  expect(stabilityProblems(given('wl-build', 'wl-plan'), only)).toEqual([needs('wl-plan')])
  expect(stabilityProblems(given('wl-build', 'wl-lost'), only)).toEqual([
    'skills: wl-lost has a class and does not exist.',
  ])
})

it('finds a row of a setting that says something else than the code', () => {
  const root = tempDir()
  mkdirSync(join(root, 'docs/reference/settings'), { recursive: true })
  const rows = (...lines: string[]) =>
    writeFileSync(
      join(root, 'docs/reference/settings/work.md'),
      [
        '| Setting | What | Takes | Default | Who |',
        '| --- | --- | --- | --- | --- |',
        ...lines,
      ].join('\n'),
    )
  const settings = {
    limit: { default: '3', who: 'Anyone', takes: (value: string) => /^\d+$/.test(value) },
  }
  const good = '| `limit` | Attempts | A number, as in `5` | `3` | Anyone |'
  rows(good)
  expect(settingProblems(root, settings)).toEqual([])
  const page = 'docs/reference/settings/work.md'
  const missing = 'The setting limit needs one row in one page of docs/reference/settings/.'
  for (const [lines, problem] of [
    [[], missing],
    [[good, good], missing],
    [[good.replace('`3`', '`4`')], `${page} says that limit is 4, and it is 3.`],
    [[good.replace('Anyone', 'Only you')], `${page} says Only you for limit, and it is Anyone.`],
    [[good.replace('`5`', '`many`')], `${page} says that limit takes many, and it does not.`],
    [[good.replace(', as in `5`', '')], `${page} has no value for limit to copy.`],
    [
      [good.replace('`limit`', '`limit` (*experimental*)')],
      `${page} has to say (*experimental*) beside a setting only when it is: limit.`,
    ],
    [[good, good.replace('`limit`', '`lost`')], `${page} explains lost, which is not a setting.`],
  ] as const) {
    rows(...lines)
    expect(settingProblems(root, settings)).toEqual([problem])
  }
})

it('has every skill, with what a person types in each client', () => {
  const skills = typedSkills(readdirSync('skills'))
  expect(skillProblems(process.cwd(), skills)).toEqual([])
  const another = typedSkills(['wl-invented'])
  const typed = another['wl-invented'] ?? []
  expect(typed.length).toBeGreaterThan(2)
  const path = 'docs/reference/skills/wl-invented.md'
  expect(skillProblems(process.cwd(), another)).toEqual([`wl-invented has no page: write ${path}.`])
  const root = tempDir()
  mkdirSync(join(root, 'docs/reference/skills'), { recursive: true })
  writeFileSync(join(root, 'docs/reference/skills.md'), '# Skills\n')
  writeFileSync(
    join(root, path),
    '# wl-invented\n\n## Three ways to ask\n\n## What it leaves\n\n## What it never does\n',
  )
  expect(skillProblems(root, another)).toEqual([
    `docs/reference/skills.md does not lead to ${path}.`,
    `${path} has no part “What it asks you”.`,
    ...typed.map(
      (one) => `${path} or docs/reference/skills.md does not say that wl-invented is ${one}.`,
    ),
  ])
})
