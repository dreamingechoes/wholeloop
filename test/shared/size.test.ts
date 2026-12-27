// The gate says when a file or a function has become too long (#713).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { functionsOf, sizeProblems } from '../../scripts/size.mjs'
import { tempDir } from '../helpers/temp.js'

const lines = (amount: number, text = 'const a = 1') => Array(amount).fill(text).join('\n')
const longFunction = (amount: number) =>
  `export function long() {\n${lines(amount - 2, '  step()')}\n}`

function problems(
  files: Record<string, string>,
  list: { files?: Record<string, number>; functions?: Record<string, number> } = {},
) {
  const root = tempDir()
  for (const [file, text] of Object.entries({
    ...files,
    'scripts/sizes.json': JSON.stringify({ files: {}, functions: {}, ...list }),
  })) {
    mkdirSync(dirname(join(root, file)), { recursive: true })
    writeFileSync(join(root, file), `${text}\n`)
  }
  return sizeProblems(root)
}

test('the source keeps its limits, with fewer exceptions each time', () => {
  expect(sizeProblems('.')).toEqual([])
  const { files, functions } = JSON.parse(readFileSync('scripts/sizes.json', 'utf8'))
  // Lower the numbers when the list gets shorter.
  expect(Object.keys(files).length).toBeLessThanOrEqual(5)
  expect(Object.keys(functions).length).toBeLessThanOrEqual(25)
  expect(Math.max(...(Object.values(functions) as number[]))).toBeLessThanOrEqual(300)
})

describe('a limit', () => {
  test.each([
    ['a file at it', { 'src/a.ts': lines(600) }, []],
    [
      'a file over it',
      { 'src/pr/command.ts': lines(601) },
      [
        'src/pr/command.ts has 601 lines, and the limit is 600.\nNext: move one of its responsibilities to a file of its own.',
      ],
    ],
    ['a function at it', { 'src/a.ts': longFunction(150) }, []],
    [
      'a function over it',
      { 'adapters/a.ts': longFunction(151) },
      [
        'adapters/a.ts: long has 151 lines, and the limit is 150.\nNext: move one of its steps to a function of its own.',
      ],
    ],
    ['a long test', { 'test/a.test.ts': lines(2000) }, []],
  ])('%s', (_name, files, expected) => {
    expect(problems(files)).toEqual(expected)
  })
})

describe('the list of what was over the limit', () => {
  const files = { 'src/a.ts': lines(700) }
  const functions = { 'src/a.ts': longFunction(200) }
  test.each([
    ['keeps a file as it is', files, { files: { 'src/a.ts': 700 } }, null],
    ['keeps a function as it is', functions, { functions: { 'src/a.ts long': 200 } }, null],
    [
      'refuses a file with one more line',
      files,
      { files: { 'src/a.ts': 699 } },
      'src/a.ts has 700 lines, and it can only become smaller than the 699 it had.',
    ],
    [
      'refuses a function with one more line',
      functions,
      { functions: { 'src/a.ts long': 199 } },
      'src/a.ts: long has 200 lines, and it can only become smaller than the 199 it had.',
    ],
    [
      'asks for the new size of what became smaller',
      files,
      { files: { 'src/a.ts': 710 } },
      'src/a.ts has 700 lines now, instead of 710.\nNext: write 700 in scripts/sizes.json, so that it cannot grow back.',
    ],
    [
      'loses a file that is within the limit',
      { 'src/a.ts': lines(600) },
      { files: { 'src/a.ts': 610 } },
      'src/a.ts is within the limit of 600 lines, or no longer there.\nNext: take it out of scripts/sizes.json, so that it cannot come back.',
    ],
    [
      'loses a function that is no longer there',
      { 'src/a.ts': 'const a = 1' },
      { functions: { 'src/a.ts long': 200 } },
      'src/a.ts: long is within the limit of 150 lines, or no longer there.',
    ],
  ])('%s', (_name, source, list, expected) => {
    const found = problems(source, list)
    if (expected === null) expect(found).toEqual([])
    else {
      expect(found).toHaveLength(1)
      expect(found[0]).toContain(expected)
    }
  })
})

test('a function is found in each shape that the formatter gives it', () => {
  const text = `export async function many(
  { root }: { root: string },
  io: Io,
): Promise<number> {
  if (
    root
  ) {
    return 0
  } else {
    return 1
  }
}

export async function typed(
  value: string,
): Promise<{
  value: string
}> {
  return { value }
}

export function gives(value: string): { release: () => void } {
  return value
}

const short = (value: string) => {
  return value
}

const list = (value: string) => [
  value,
]

const chain = (value: string) =>
  value
    .trim()

export const command = {
  usage: [],
  async run(args, io) {
    try {
      return 0
    } catch (error) {
      return 1
    }
  },
}

for (const one of [1]) {
  show(one)
}
`
  expect(functionsOf(text)).toEqual([
    { name: 'many', line: 1, lines: 12 },
    { name: 'typed', line: 14, lines: 7 },
    { name: 'gives', line: 22, lines: 3 },
    { name: 'short', line: 26, lines: 3 },
    { name: 'list', line: 30, lines: 3 },
    { name: 'chain', line: 34, lines: 3 },
    { name: 'run', line: 40, lines: 7 },
  ])
})
