// What each client says when no turn can work, which must not look like an error of the task.
import { describe, expect, it } from 'vitest'
import { ADAPTERS } from '../../adapters/index.js'
import { hostProblem } from '../../src/hosts/answer.js'

const soon = Math.floor(Date.now() / 1000) + 3600
const lines = (...events: object[]) => events.map((event) => JSON.stringify(event)).join('\n')
const failed = (code: string, result = 'It failed.') =>
  lines(
    { type: 'assistant', error: code, message: { content: [] } },
    { type: 'result', is_error: true, result },
  )
const rejected = {
  type: 'rate_limit_event',
  rate_limit_info: { status: 'rejected', resetsAt: soon },
}
const until = new Date(soon * 1000).toISOString()

describe('the problem of a client', () => {
  it.each([
    ['claude', '', failed('authentication_failed'), { kind: 'sign-in' }],
    ['claude', '', `${lines(rejected)}\n${failed('rate_limit')}`, { kind: 'limit', until }],
    ['claude', '', failed('billing_error'), { kind: 'limit' }],
    ['claude', '', failed('overloaded'), { kind: 'service' }],
    ['claude', '', failed('invalid_request'), undefined],
    ['claude', '', lines({ type: 'result', api_error_status: 401 }), { kind: 'sign-in' }],
    ['claude', 'Invalid API key · Please run /login', '', { kind: 'sign-in' }],
    ['codex', "You've hit your usage limit. Try again later.", '', { kind: 'limit' }],
    ['codex', 'unexpected status 401 Unauthorized: Missing bearer', '', { kind: 'sign-in' }],
    ['codex', 'stream disconnected before completion', '', { kind: 'service' }],
    ['codex', 'The model did not finish.', '', undefined],
    [
      'opencode',
      'Free tier',
      lines({ type: 'error', error: { name: 'FreeUsageLimitError' } }),
      { kind: 'limit' },
    ],
    [
      'opencode',
      'Something of its provider',
      lines({ type: 'error', error: { name: 'APIError', data: { statusCode: 503 } } }),
      { kind: 'service' },
    ],
    [
      'opencode',
      '',
      lines({ type: 'error', error: { name: 'ProviderAuthError' } }),
      { kind: 'sign-in' },
    ],
    ['opencode', 'Client unavailable', '', undefined],
    // A number of a test or of a line is not a status.
    ['opencode', 'Expected 429 items and got 401', '', undefined],
  ])('%s: %s', (client, error, output, expected) => {
    expect(ADAPTERS[client]?.headless.problem?.(error, output)).toEqual(expected)
  })

  it('reads the moment that a client gives in the time of this machine', () => {
    const at = new Date(Date.now() + 26 * 60 * 60_000)
    at.setSeconds(0, 0)
    const day = at.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
    const clock = at.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
    const said = `You've hit your usage limit. Try again at ${day}th, ${at.getFullYear()} ${clock.replace(/\s/, ' ')}.`
    expect(ADAPTERS.codex?.headless.problem?.(said, '')).toEqual({
      kind: 'limit',
      until: at.toISOString(),
    })
    // A moment that already passed says nothing of the next one.
    expect(
      ADAPTERS.codex?.headless.problem?.('usage limit, try again at Jan 1st, 2020 3:05 PM', ''),
    ).toEqual({ kind: 'limit' })
  })
})

it.each([
  ['The code host does not answer, so main was not pushed.', { kind: 'service' }],
  ['gh is not signed in.', { kind: 'sign-in' }],
  ['wl pr exited 3: HTTP 502: Bad Gateway', { kind: 'service' }],
  ['The push of main was rejected, probably because the remote branch has changed.', undefined],
])('tells a silent code host from a refusal: %s', (text, expected) => {
  expect(hostProblem(text)).toEqual(expected)
})
