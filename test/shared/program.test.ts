import { chmodSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { program } from '../../src/shared/program.js'
import { tempDir } from '../helpers/temp.js'

it('finds the program that the PATH would start', () => {
  const root = tempDir()
  const [folder, plain, first, second] = ['folder', 'plain', 'first', 'second'].map((name) =>
    join(root, name),
  ) as [string, string, string, string]
  for (const path of [join(folder, 'tool'), plain, first, second])
    mkdirSync(path, { recursive: true })
  for (const path of [plain, first, second]) writeFileSync(join(path, 'tool'), '')
  for (const path of [first, second]) chmodSync(join(path, 'tool'), 0o755)
  // A folder with that name and a file that cannot run are passed over.
  const PATH = [join(root, 'missing'), folder, plain, first, second].join(':')
  expect(program('tool', { PATH })).toBe(join(first, 'tool'))
  expect(program('other', { PATH })).toBe('other')
  expect(program('tool', {})).toBe('tool')
  // What a relative or an empty entry means depends on where the program starts.
  expect(program('tool', { PATH: `bin:${first}` })).toBe('tool')
  expect(program('tool', { PATH: `:${first}` })).toBe('tool')
})
