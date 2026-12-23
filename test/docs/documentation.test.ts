// The CLI registry and extension declarations are authoritative; generated docs cannot drift.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import {
  brokenLinks,
  commandDocument,
  documentationProblems,
  extensionDocument,
} from '../../scripts/documentation.mjs'
import { COMMANDS, MOMENTS } from '../../src/cli/commands.js'
import { tempDir } from '../helpers/temp.js'

it('keeps the published documentation and every local link current', () => {
  expect(documentationProblems(process.cwd(), COMMANDS, MOMENTS)).toEqual([])
  expect(readFileSync('README.md', 'utf8').trimEnd().split('\n').length).toBeLessThan(200)
})

it('reports stale commands and interfaces and missing relative anchors', () => {
  const root = tempDir()
  for (const dir of ['docs', 'schemas', 'src/install'])
    mkdirSync(join(root, dir), { recursive: true })
  const commands = { sample: { summary: 'A sample command', usage: ['wl sample'] } }
  const moments = [{ title: 'Try it', commands: ['sample'] }]
  const template =
    '<!-- generated: adapter -->\n<!-- end: adapter -->\n<!-- generated: recipe -->\n<!-- end: recipe -->\n'
  const adapter = 'export interface Adapter { id: string }\n'
  const recipe = '{"type":"object"}\n'
  writeFileSync(join(root, 'src/install/adapter.ts'), adapter)
  writeFileSync(join(root, 'schemas/recipe@1.json'), recipe)
  writeFileSync(join(root, 'docs/commands.md'), commandDocument(commands, moments))
  writeFileSync(join(root, 'docs/extending.md'), extensionDocument(template, adapter, recipe))
  writeFileSync(join(root, 'docs/philosophy.md'), '# Glossary\n\n## Run\n\n## Run\n')
  const readme =
    '[Run](docs/philosophy.md#run)\n[Duplicate](docs/philosophy.md#run-1)\n```md\n[Example](missing.md)\n```\n'
  writeFileSync(join(root, 'README.md'), readme)
  expect(documentationProblems(root, commands, moments)).toEqual([])
  expect(
    brokenLinks(root, 'README.md', '[X](docs/philosophy.md#missing)\n[Y](missing.md)'),
  ).toEqual(['README.md: docs/philosophy.md#missing', 'README.md: missing.md'])
  writeFileSync(join(root, 'src/install/adapter.ts'), `${adapter}export interface New {}\n`)
  expect(documentationProblems(root, commands, moments)).toEqual([
    'docs/extending.md interfaces are stale; run npm run docs.',
  ])
  writeFileSync(join(root, 'src/install/adapter.ts'), adapter)
  writeFileSync(join(root, 'schemas/recipe@1.json'), '{"type":"string"}\n')
  expect(documentationProblems(root, commands, moments)).toEqual([
    'docs/extending.md interfaces are stale; run npm run docs.',
  ])
  writeFileSync(join(root, 'README.md'), `${readme}[Unknown](docs/philosophy.md#missing)\n`)
  expect(
    documentationProblems(
      root,
      { ...commands, another: { summary: 'New', usage: ['wl another'] } },
      [{ title: 'Try it', commands: ['sample', 'another'] }],
    ),
  ).toEqual([
    'docs/commands.md is stale; run npm run docs.',
    'docs/extending.md interfaces are stale; run npm run docs.',
    'README.md: docs/philosophy.md#missing',
  ])
})
