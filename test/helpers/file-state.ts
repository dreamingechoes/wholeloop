// The files that a worker runs share its modules, so that a project prepared for one of them also
// serves the next (#482). This runs around each file, and fails the one that would change another.
import { afterAll, beforeAll, expect, vi } from 'vitest'
import { setEventSession } from '../../src/state/store.js'
import { emptyClientHome } from './io.js'
import { removeTemporary } from './temp.js'

const variables = { ...process.env }
const folder = process.cwd()

// The last command of the file before can have left the session it recorded.
beforeAll(() => setEventSession(null))

afterAll(() => {
  removeTemporary()
  emptyClientHome()
  expect(vi.isFakeTimers(), 'The file left a fake clock.').toBe(false)
  expect({ ...process.env }, 'The file left other variables.').toEqual(variables)
  expect(process.cwd(), 'The file left another current folder.').toBe(folder)
})
