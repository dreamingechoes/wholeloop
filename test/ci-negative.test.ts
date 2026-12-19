// A disposable pull request checks the hosted failure path while preserving the local hook.
import { expect, it } from 'vitest'

it('demonstrates a failing hosted check', () => {
  expect(process.env.GITHUB_ACTIONS).not.toBe('true')
})
