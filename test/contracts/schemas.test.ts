// The shipped files must match the declarations and preserve every field of a released version.
import { spawnSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'
import { publishedSchemas } from '../../src/contracts/published.js'
import {
  boolean,
  literal,
  number,
  object,
  optional,
  type Schema,
  string,
  union,
} from '../../src/contracts/schema.js'
import { tempRepo } from '../helpers/temp.js'

const root = new URL('../../', import.meta.url)
const schemaDir = new URL('schemas/', root)

type Published = Schema & { title: string; $schema: string }
type PublishedFiles = Record<string, Published>

/** Existing fields keep their type and presence. Closed objects can gain optional fields. */
function compatible(before: Schema, after: Schema, extendUnion = false): boolean {
  if ('anyOf' in before && 'anyOf' in after)
    return (
      (extendUnion || before.anyOf.length === after.anyOf.length) &&
      before.anyOf.every((old) => after.anyOf.some((current) => compatible(old, current)))
    )
  if ('type' in before && 'type' in after) {
    if (before.type === 'array' && after.type === 'array')
      return compatible(before.items, after.items)
    if (before.type === 'object' && after.type === 'object') {
      if (before.additionalProperties !== false || after.additionalProperties !== false)
        return (
          before.additionalProperties !== false &&
          after.additionalProperties !== false &&
          before.minProperties === after.minProperties &&
          compatible(before.additionalProperties, after.additionalProperties)
        )
      return (
        after.required.length === before.required.length &&
        before.required.every((name) => after.required.includes(name)) &&
        Object.entries(before.properties).every(([name, old]) => {
          const current = after.properties[name]
          return (
            Object.hasOwn(after.properties, name) &&
            current !== undefined &&
            compatible(old, current)
          )
        })
      )
    }
    return before.type === after.type
  }
  if ('enum' in before && 'enum' in after)
    return (
      before.enum.length === after.enum.length &&
      before.enum.every((value) => after.enum.includes(value))
    )
  return 'const' in before && 'const' in after && before.const === after.const
}

function committedSchemas(cwd: URL, revision: string): PublishedFiles {
  const git = (args: string[], input = '') => {
    const result = spawnSync('git', args, { cwd, input, maxBuffer: 64 * 1024 * 1024 })
    if (result.status !== 0)
      throw new Error(result.stderr.toString().trim(), { cause: result.error })
    return result.stdout
  }
  const paths = git(['ls-tree', '-r', '--name-only', revision, '--', 'schemas'])
    .toString()
    .split('\n')
    .filter(Boolean)
  // One process reads every file. Each one follows a line that ends with its size in bytes.
  const objects = git(
    ['cat-file', '--batch'],
    paths.map((path) => `${revision}:${path}\n`).join(''),
  )
  let at = 0
  return Object.fromEntries(
    paths.map((path) => {
      const start = objects.indexOf('\n', at) + 1
      const size = Number(objects.toString('utf8', at, start).trim().split(' ').at(-1))
      at = start + size + 1
      return [
        path.slice('schemas/'.length),
        JSON.parse(objects.toString('utf8', start, start + size)) as Published,
      ]
    }),
  )
}

function breakingSchemas(before: PublishedFiles, after: PublishedFiles): string[] {
  return Object.entries(before).flatMap(([file, old]) => {
    const current = after[file]
    if (!current) {
      const version = /^(.*)@(\d+)\.json$/.exec(file)
      const next = version && after[`${version[1]}@${Number(version[2]) + 1}.json`]
      // An output may switch versions immediately or keep serving both contracts during migration.
      return next ? [] : [file]
    }
    return current.title === old.title &&
      current.$schema === old.$schema &&
      compatible(old, current, old.title.startsWith('wholeloop/event@'))
      ? []
      : [file]
  })
}

describe('published schemas', () => {
  const current: PublishedFiles = publishedSchemas()

  it('ships each contract under its versioned name and keeps it current', () => {
    expect(readdirSync(schemaDir).sort()).toEqual(Object.keys(current).sort())
    for (const [file, schema] of Object.entries(current)) {
      expect(JSON.parse(readFileSync(new URL(file, schemaDir), 'utf8')), file).toEqual(schema)
    }
  })

  it('preserves committed versions', () => {
    // HEAD covers local edits. A default branch ref also covers commits on a topic branch.
    const upstream = ['origin/main', 'main'].find(
      (ref) =>
        spawnSync('git', ['rev-parse', '--verify', '--quiet', ref], { cwd: root }).status === 0,
    )
    for (const revision of ['HEAD', ...(upstream ? [upstream] : [])]) {
      const before = committedSchemas(root, revision)
      // QA entered the default branch with two drafts. Only the exact unpublished pair can
      // collapse to the first public version. Every later edit must preserve that contract.
      if (
        before['qa@2.json'] &&
        ['qa@1.json', 'qa@2.json'].every(
          (name, index) =>
            spawnSync('git', ['rev-parse', `${revision}:schemas/${name}`], { cwd: root })
              .stdout.toString()
              .trim() ===
            [
              'f4d38073385d181fdcc571b87b600f437b7d6aac',
              '753977274936284f5f37ced30cfaad9475c3db8d',
            ][index],
        )
      ) {
        const draft = before['qa@2.json']
        expect(current['qa@1.json']).toEqual(
          JSON.parse(JSON.stringify(draft).replaceAll('qa@2', 'qa@1')),
        )
        delete before['qa@1.json']
        delete before['qa@2.json']
      }
      expect(breakingSchemas(before, current), revision).toEqual([])
    }
  })
})

const prior = object({ slug: string, count: optional(number), detail: object({ ok: boolean }) })
it.each([
  [
    'add an optional field',
    object({ ...prior.properties, count: optional(number), note: optional(string) }),
    true,
  ],
  [
    'add a required field',
    object({ ...prior.properties, count: optional(number), note: string }),
    false,
  ],
  ['remove an optional field', object({ slug: string, detail: prior.properties.detail }), false],
  [
    'rename a required field',
    object({ name: string, count: optional(number), detail: prior.properties.detail }),
    false,
  ],
  [
    'change a nested type',
    object({ slug: string, count: optional(number), detail: object({ ok: string }) }),
    false,
  ],
  ['change optional to required', object(prior.properties), false],
] as const)('checks whether a version can %s', (_name, after, expected) => {
  expect(compatible(prior, after)).toBe(expected)
})

it('allows a new event type while retaining the existing variants', () => {
  const start = object({ type: literal('start'), slug: string })
  const finish = object({ type: literal('finish'), slug: string })
  const check = object({ type: literal('check'), passed: boolean })
  expect(compatible(union(start, finish), union(start, finish, check), true)).toBe(true)
  expect(compatible(union(start, finish), union(start, check), true)).toBe(false)
})

it('requires a new version to replace a contract read from a commit', () => {
  const meta = { $schema: 'https://json-schema.org/draft/2020-12/schema' }
  const first = { ...meta, title: 'wholeloop/sample@1', ...object({ count: number }) }
  const repo = tempRepo({ 'schemas/sample@1.json': JSON.stringify(first) })
  const committed = committedSchemas(pathToFileURL(repo), 'HEAD')
  const second = { ...meta, title: 'wholeloop/sample@2', ...object({ count: string }) }

  expect(
    breakingSchemas(committed, { 'sample@1.json': { ...second, title: first.title } }),
  ).toEqual(['sample@1.json'])
  expect(breakingSchemas(committed, {})).toEqual(['sample@1.json'])
  expect(breakingSchemas(committed, { 'sample@2.json': second })).toEqual([])
  expect(breakingSchemas(committed, { ...committed, 'sample@2.json': second })).toEqual([])
})
