import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { expect, it } from 'vitest'
import { layerProblems } from '../../scripts/layers.mjs'
import { tempDir } from '../helpers/temp.js'

const LAYERS = { shared: 'base', state: 'state', plan: 'parts', build: 'parts', cli: 'commands' }
const FILES = {
  'src/shared/errors.ts': 'export const fail = 1\n',
  'src/state/store.ts': "import { fail } from '../shared/errors.js'\nexport const read = fail\n",
  'src/plan/start.ts': "import { read } from '../state/store.js'\nexport const start = read\n",
  'src/plan/command.ts': "import { start } from './start.js'\nexport const plan = start\n",
  'src/build/start.ts': "import { start } from '../plan/start.js'\nexport const build = start\n",
  'src/cli/run.ts': "import { plan } from '../plan/command.js'\nexport const run = plan\n",
}

function problems(
  files: Record<string, string> = {},
  both: Record<string, string> = {},
  layers = {},
) {
  const root = tempDir()
  const list = JSON.stringify({ layers: { ...LAYERS, ...layers }, both })
  for (const [file, text] of Object.entries({ ...FILES, ...files, 'scripts/layers.json': list })) {
    mkdirSync(dirname(join(root, file)), { recursive: true })
    writeFileSync(join(root, file), text)
  }
  return layerProblems(root)
}

it('has the source of wholeloop in its layers, with fewer pairs each time', () => {
  expect(layerProblems('.')).toEqual([])
  const { both } = JSON.parse(readFileSync('scripts/layers.json', 'utf8'))
  // A new pair needs another one to leave. Lower the number when the list gets shorter.
  expect(Object.keys(both).length).toBeLessThanOrEqual(67)
})

it('accepts imports that go down, and the entry of a command beside its part', () => {
  expect(problems()).toEqual([])
})

it('explains the four layers to a folder without one', () => {
  const [problem, ...others] = problems({ 'src/export/csv.ts': 'export const csv = 1\n' })
  expect(others).toEqual([])
  expect(problem).toContain('src/export has no layer.')
  for (const layer of ['base', 'state', 'parts', 'commands'])
    expect(problem).toContain(`  ${layer} `)
})

it('asks to take out a folder that no longer exists', () => {
  expect(problems({}, {}, { gone: 'parts' })).toEqual([
    'gone is in scripts/layers.json and has no files. Take it out.',
  ])
})

it.each([
  ['src/shared/up.ts', 'src/state/store.ts', "import { read } from '../state/store.js'\n"],
  ['src/shared/up.ts', 'src/plan/start.ts', "import type { Plan } from '../plan/start.js'\n"],
  ['src/shared/up.ts', 'src/cli/run.ts', "export { run } from '../cli/run.js'\n"],
  ['src/state/up.ts', 'src/build/start.ts', "const later = import('../build/start.js')\n"],
  ['src/state/up.ts', 'src/cli/run.ts', "import '../cli/run.js'\n"],
  ['src/plan/up.ts', 'src/plan/command.ts', "import * as own from './command.js'\n"],
  ['src/build/up.ts', 'src/cli/run.ts', "import {\n  run,\n  type Run,\n} from '../cli/run.js'\n"],
])('names both files when %s imports %s', (from, to, text) => {
  const found = problems({ [from]: text })
  expect(found).toHaveLength(1)
  expect(found[0]).toContain(`${from} (`)
  expect(found[0]).toContain(`imports ${to} (`)
})

const BACK = {
  'src/plan/again.ts': "import { build } from '../build/start.js'\nexport const a = build\n",
}

it('allows a pair of parts in both directions only with its reason', () => {
  expect(problems(BACK, { 'build plan': 'A plan starts a build.' })).toEqual([])
  for (const both of [{}, { 'build plan': ' ' }]) {
    const found = problems(BACK, both as Record<string, string>)
    expect(found).toHaveLength(1)
    expect(found[0]).toContain(
      'build and plan import each other: src/build/start.ts > src/plan/start.ts, src/plan/again.ts > src/build/start.ts.',
    )
  }
})

it('makes a pair leave the list once it is not needed', () => {
  const [problem] = problems({}, { 'build plan': 'A plan starts a build.' })
  expect(problem).toContain('build and plan no longer import each other.')
})

it('ties nothing for a type, which is gone when the code runs', () => {
  const type = "import type { Build } from '../build/start.js'\n"
  const inline = "import { type Build } from '../build/start.js'\n"
  expect(problems({ 'src/plan/again.ts': type })).toEqual([])
  expect(problems({ 'src/plan/again.ts': inline })).toEqual([])
})

it('finds files that import each other in a circle', () => {
  const found = problems({
    'src/plan/one.ts': "import { two } from './two.js'\nexport const one = two\n",
    'src/plan/two.ts': "import { three } from './three.js'\nexport const two = three\n",
    'src/plan/three.ts': "import { one } from './one.js'\nexport const three = one\n",
  })
  expect(found).toEqual([
    'These files import each other in a circle: src/plan/one.ts, src/plan/three.ts, src/plan/two.ts. Move what they share to a file of its own.',
  ])
})
