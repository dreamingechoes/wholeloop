// The config commit says what it changes, whatever that is (#247).
import { expect, it } from 'vitest'
import { settingsCommitMessage } from '../../src/build/settings-commit.js'

const CHECKS = [{ name: 'test', command: 'npm test' }]
const checks = { checks: CHECKS }

it.each([
  ['a new config', null, checks, 'chore(wholeloop): declare the checks for this project'],
  [
    'a changed check',
    checks,
    { checks: [] },
    'chore(wholeloop): declare the checks for this project',
  ],
  [
    'one setting',
    checks,
    { ...checks, site: 'https://example.com' },
    'chore(wholeloop): update the site setting',
  ],
  [
    'two settings',
    checks,
    { ...checks, site: 'https://example.com', limit: 5 },
    'chore(wholeloop): update the site and limit settings',
  ],
  [
    'checks and a setting',
    { site: 'https://example.com' },
    { site: 'https://example.org', ...checks },
    'chore(wholeloop): declare the checks and update the site setting',
  ],
  [
    'more settings than a subject holds',
    checks,
    {
      ...checks,
      site: 'https://example.com',
      limit: 5,
      approvals: 'spec',
      'worktree-links': '.env',
    },
    'chore(wholeloop): update the settings',
  ],
] as const)('names %s', (_name, before, after, subject) => {
  const message = settingsCommitMessage(before, after, CHECKS)
  expect(message.split('\n')[0]).toBe(subject)
  expect(subject.length).toBeLessThanOrEqual(72)
})

it('lists each changed setting in the body, a removed one as removed', () => {
  expect(
    settingsCommitMessage(
      { ...checks, limit: 5 },
      { ...checks, site: 'https://example.com' },
      CHECKS,
    ),
  ).toBe(
    'chore(wholeloop): update the limit and site settings\n\nSettings changed:\n\n- limit: removed\n- site: https://example.com\n',
  )
})
