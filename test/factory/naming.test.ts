import { expect, it } from 'vitest'
import { QUEUE } from '../../measure/smoke/factory.js'
import { sameRepositoryIssue } from '../../src/plan/issue.js'
import { taskSlug } from '../../src/plan/naming.js'

const [firstTask] = QUEUE

it.each([
  ['git@github.com:example/fixture.git', 'https://github.com/example/fixture/issues/31', 31],
  ['https://github.com/example/fixture.git', 'https://github.com/example/fixture/issues/31', 31],
  ['ssh://git@github.com/example/fixture.git', 'https://github.com/other/fixture/issues/31', null],
  [
    'https://github.com/example/fixture.git',
    'https://tracker.invalid/example/fixture/issues/31',
    null,
  ],
  ['https://github.com/example/fixture.git', 'https://github.com/example/fixture/issues/32', null],
] as const)('resolves a closing issue only when %s matches %s', (remote, url, expected) => {
  expect(
    sameRepositoryIssue(remote, { id: '31', title: firstTask.title, body: firstTask.body, url }),
  ).toBe(expected)
})

it('keeps tracker title slugs readable and distinct on a collision', () => {
  expect(taskSlug('Label the home link', '12', () => false)).toBe('label-home-link')
  expect(taskSlug('Label the home link', '12', (name) => name === 'label-home-link')).toBe(
    'label-home-link-12',
  )
  expect(taskSlug('Éclairage', '13', () => false)).toBe('eclairage-task')
})
