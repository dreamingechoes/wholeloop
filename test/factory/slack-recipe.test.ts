// A stop that needs the person reaches them through another service (#630), once, and with a new try when
// the service did not take it.
import { expect, it } from 'vitest'
import { configureFactory, QUEUE } from '../../measure/smoke/factory.js'
import { appendEvent } from '../../src/state/store.js'
import { SECRET, standIn, towards } from '../check/service-recipes.js'
import { watchFixture } from './watch-fixture.js'

const [task] = QUEUE
const ADDRESS = `https://hooks.slack.com/services/${SECRET}`

it('sends a stop once, tries a failed one again, and hides what is secret', async () => {
  const f = watchFixture()
  await configureFactory(f, [])
  let failing = 1
  const server = await standIn(() => (failing-- > 0 ? { status: 503, json: '' } : { json: 'ok' }))
  try {
    Object.assign(f.env, towards(server.url), {
      ...{ SLACK_WEBHOOK_URL: ADDRESS, FIXTURE_API_TOKEN: 'fixture-value-to-hide' },
    })
    await f.scripted('policy', 'grant', '--without-walls', '--points', 'spec', '--until', 'planned')
    await f.scripted('config', 'apply', 'slack-notice', '--user')
    const id = f.parked(task, 'shorten-titles')
    appendEvent(f.store, id, f.project, {
      type: 'factory.stopped',
      stop: {
        reason: 'client',
        message: `The client rejected fixture-value-to-hide at ${ADDRESS} for <!channel>.`,
        next: 'Review the client error.',
      },
    })
    const counts: number[] = []
    const count = () => void counts.push(server.asked.length)
    const { report } = await f.watch([count, count, count, f.stop])
    expect(counts).toEqual([1, 2, 2])
    expect(report.escalations).toEqual([
      expect.objectContaining({ slug: 'shorten-titles', notification: 'sent' }),
    ])
    const texts = server.asked.map(({ body }) => (body as { text: string }).text)
    expect(texts[1]).toBe(texts[0])
    expect(texts[0]).toMatch(/^shorten-titles \(refusal\)\nThe client rejected &lt;hidden&gt; at /)
    expect(texts[0]).toContain('&lt;!channel&gt;')
    expect(texts[0]).toContain('\nNext: ')
    expect(texts.join('\n')).not.toMatch(/fixture-value-to-hide|<!/)
    expect(texts.join('\n')).not.toContain(SECRET)
  } finally {
    server.close()
  }
})
