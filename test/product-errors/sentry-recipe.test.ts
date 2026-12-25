// The errors of a release, read from another service by its recipe (#629).
import { expect, it } from 'vitest'
import { type Asked, SECRET, standIn, towards } from '../check/service-recipes.js'
import { call, fixture, NEW, OLD, SLUG } from './fixture.js'

it('shows what is new after a release in wl rollout and wl learn', async () => {
  const f = await fixture({ binding: 'none' })
  const issue = (number: number, title: string, firstSeen: string) => ({
    ...{ shortId: `WEB-${number}`, title, count: '38', userCount: 12, firstSeen, lastSeen: NEW },
    ...{ culprit: 'titles', metadata: {}, level: 'error' },
    permalink: `https://example.sentry.io/issues/${number}/`,
  })
  const server = await standIn(({ headers }: Asked) => ({
    ...(headers.authorization === `Bearer ${SECRET}` ? {} : { status: 401 }),
    json: [issue(1, 'TypeError: price is undefined', NEW), issue(2, 'An old one', OLD)],
  }))
  try {
    const env = { SENTRY_ORG: 'example', SENTRY_PROJECT: 'web', ...towards(server.url) }
    await f.done(['config', 'apply', 'sentry-errors'])
    const { out } = await f.done(call, { ...env, SENTRY_AUTH_TOKEN: SECRET })
    expect(out).toContain('WEB-1  "TypeError: price is undefined"  38 times, 12 people')
    expect(out).toContain('Seen before: 1 error, not shown.')
    const learned = await f.done(['learn', SLUG, '--errors'], { ...env, SENTRY_AUTH_TOKEN: SECRET })
    expect(learned.out).toContain('https://example.sentry.io/issues/1/')
    // The same recipe says what nobody has resolved, so that the factory can correct it.
    const signals = await f.done(['signals', 'sentry-errors'], {
      ...env,
      SENTRY_AUTH_TOKEN: SECRET,
    })
    expect(signals.out).toContain('WEB-1')
    expect(server.asked.at(-1)?.url.searchParams.get('query')).toBe('is:unresolved')
    const refused = await f.done(call, { ...env, SENTRY_AUTH_TOKEN: 'another' })
    expect(refused.out).toContain('did not answer, so new errors since')
    expect(out + learned.out + refused.out + JSON.stringify(f.events())).not.toContain(SECRET)
  } finally {
    server.close()
  }
})
