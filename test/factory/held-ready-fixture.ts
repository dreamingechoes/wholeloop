// A factory with a policy that marks a draft ready by itself, and a host whose checks each case ends.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { configureFactory, type QUEUE } from '../../measure/smoke/factory.js'
import { watchFixture } from './watch-fixture.js'

const check = (bucket: 'pending' | 'pass') => ({
  ...{ name: 'test-linux', workflow: 'Fixture CI', state: bucket.toUpperCase(), bucket },
  ...{ required: true, link: 'https://github.com/example/fixture/actions/runs/1/job/1' },
})

export async function granted(queue: (typeof QUEUE)[number][], ...policy: string[]) {
  const f = watchFixture()
  await configureFactory(f, queue)
  await f.notifier()
  for (const [key, value] of [
    ['review-model', 'fixture/reader'],
    ['review-minimum', '10'],
    ['review-rounds', '1'],
    ['review-angles', 'correctness,tests'],
  ] as const)
    await f.scripted('config', 'set', key, value, '--user')
  /** Again, for a case that changes what a grant keeps. */
  const grant = () =>
    f.scripted(
      ...[
        'policy',
        'grant',
        '--without-walls',
        '--review',
        'angles',
        '--runs',
        '4',
        '--hours',
        '1,2',
      ],
      ...['--paths', 'titles.js,titles.test.js', ...policy],
    )
  await grant()
  const file = join(f.project, '..', 'feedback.json')
  f.env.WL_SMOKE_FEEDBACK = file
  const host = (bucket: 'pending' | 'pass') =>
    writeFileSync(file, JSON.stringify({ nextChecks: [check(bucket)] }))
  host('pending')
  return { ...f, host, grant }
}
export const READY = ['--until', 'ready', '--points', 'spec,result,ready']
