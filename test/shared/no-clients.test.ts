// A test that names no client never starts the one of the person who runs it.
import { existsSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { expect, it } from 'vitest'
import { BUNDLED_ADAPTERS } from '../../adapters/index.js'

it.each(Object.keys(BUNDLED_ADAPTERS))('does not find %s in the PATH of the tests', (client) => {
  const folders = (process.env.PATH ?? '').split(delimiter)
  expect(folders.filter((folder) => existsSync(join(folder, client)))).toEqual([])
  // The rest of what was beside it is still there.
  expect(folders.some((folder) => existsSync(join(folder, 'git')))).toBe(true)
})
