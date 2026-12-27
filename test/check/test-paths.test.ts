// Settings and detection propose repository-relative file patterns without writing config.
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { testPaths, testSensitivity } from '../../src/check/chosen.js'
import { DEFAULT_TEST_PATHS } from '../../src/check/settings/checks.js'
import { run } from '../../src/cli/run.js'
import { memoryIo } from '../helpers/io.js'
import { tempRepo } from '../helpers/temp.js'

it('proposes detected tests and shows the default and chosen preferences', async () => {
  const root = tempRepo({ 'test/verify.py': '', 'src/title.test.ts': '', 'src/ordinary.ts': '' })
  const detect = memoryIo(root)
  expect(await run(['config', 'detect', '--json'], detect)).toBe(0)
  expect(JSON.parse(detect.stdout.join('')).testPaths).toEqual(['**/test/**', '**/*.test.*'])
  expect(existsSync(join(root, '.wholeloop', 'config.json'))).toBe(false)
  expect(testPaths(null)).toEqual(DEFAULT_TEST_PATHS.split(','))
  expect(testSensitivity(null)).toBe('required')
  for (const mode of ['required', 'reported', 'off']) {
    const io = memoryIo(root)
    expect(await run(['config', 'set', 'test-sensitivity', mode], io)).toBe(0)
    const show = memoryIo(root)
    expect(await run(['config', 'show', '--json'], show)).toBe(0)
    expect(JSON.parse(show.stdout.join('')).settings).toContainEqual({
      key: 'test-sensitivity',
      value: mode,
      source: 'file',
    })
  }
  expect(await run(['config', 'set', 'test-paths', 'test/**,src/*.test.ts'], memoryIo(root))).toBe(
    0,
  )
  const show = memoryIo(root)
  await run(['config', 'show', '--json'], show)
  expect(JSON.parse(show.stdout.join('')).settings).toContainEqual({
    key: 'test-paths',
    value: 'test/**,src/*.test.ts',
    source: 'file',
  })
})
