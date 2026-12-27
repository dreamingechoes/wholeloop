// A setting is written in one place, so one that is added there has to reach everything that lists them.
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { beforeAll, describe, expect, it } from 'vitest'
import { settingProblems } from '../../scripts/documentation.mjs'
import { DESCRIBED_SETTINGS } from '../../src/cli/described.js'
import { memoryIo } from '../helpers/io.js'
import { tempDir, tempRepo } from '../helpers/temp.js'

const DECLARED = resolve('src/check/settings/work.ts')
const INVENTED = `
  'title-style': {
    when: 'Plan',
    who: 'any layer',
    default: 'short',
    help: 'short or long: how the title of a spec reads',
    parse: (value: string): Parsed =>
      value === 'short' || value === 'long' ? { value } : { problem: 'title-style must be short or long.' },
  },
`

type Bundle = {
  run: typeof import('../../src/cli/run.js')['run']
  DESCRIBED_SETTINGS: typeof DESCRIBED_SETTINGS
}
let wl: Bundle

beforeAll(async () => {
  const outfile = join(tempDir(), 'invented.mjs')
  await build({
    stdin: {
      contents:
        "export { run } from './src/cli/run.ts'\nexport { DESCRIBED_SETTINGS } from './src/cli/described.ts'\n",
      resolveDir: resolve('.'),
      loader: 'ts',
    },
    ...{ outfile, bundle: true, platform: 'node', format: 'esm', logLevel: 'silent' },
    define: Object.fromEntries(
      ['RECIPES', 'CONVENTIONS', 'GUIDES', 'SKILLS', 'STAND_INS']
        .map((name) => [`__WL_${name}__`, '{}'])
        .concat(['VERSION', 'PAGE', 'PROOF', 'STATES'].map((name) => [`__WL_${name}__`, '""'])),
    ),
    plugins: [
      {
        name: 'invented setting',
        setup: ({ onLoad }) =>
          onLoad({ filter: /settings\/work\.ts$/ }, ({ path }) => {
            const text = readFileSync(path, 'utf8')
            const start = 'export const workSettings = {\n'
            if (path !== DECLARED || !text.includes(start)) throw new Error(`Look at ${path}.`)
            return { contents: text.replace(start, `${start}${INVENTED}`), loader: 'ts' }
          }),
      },
    ],
  })
  wl = await import(pathToFileURL(outfile).href)
})

describe('a setting added in its place', () => {
  it('is shown under its moment, set, and refused with its own words', async () => {
    const dir = tempRepo()
    const env = { HOME: tempDir() }
    const show = async () => {
      const io = memoryIo(dir, env)
      expect(await wl.run(['config', 'show', '--all'], io)).toBe(0)
      return io.stdout.join('\n')
    }
    expect(await show()).toMatch(/\nPlan\n(?: {2}.*\n)* {2}title-style +short {2}\(default\)\n/)
    expect(await wl.run(['config', 'set', 'title-style', 'long'], memoryIo(dir, env))).toBe(0)
    expect(await show()).toMatch(/ {2}title-style +long {2}\(\.wholeloop\/config\.json\)\n/)
    const refused = memoryIo(dir, env)
    expect(await wl.run(['config', 'set', 'title-style', 'loud'], refused)).toBe(3)
    expect(refused.stderr.join('\n')).toContain('title-style must be short or long.')
  })

  it('is asked for by the check of the documentation', () => {
    expect(settingProblems(process.cwd(), DESCRIBED_SETTINGS)).toEqual([])
    expect(settingProblems(process.cwd(), wl.DESCRIBED_SETTINGS)).toEqual([
      'The setting title-style needs one row in one page of docs/reference/settings/.',
    ])
  })
})
