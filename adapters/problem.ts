// What the clients have in common when they say that no turn can work now: no account, an allowance that
// ended, or a service that does not answer. An unknown error stays one of the task, as it always was.
import type { ClientProblem } from '../src/install/adapter.js'

const LIMIT =
  /\b(?:usage|rate|spend|free|session|weekly) ?limit|too many requests|insufficient (?:quota|balance)|quota (?:exceeded|reached)|out of credits|credit balance/i
const SIGN_IN =
  /not (?:logged|signed) in|\bunauthorized\b|auth(?:entication)? (?:failed|error)|invalid (?:api|authentication|x-api)[ -](?:key|credentials)|(?:token|session|credentials?)[^.\n]{0,40}expired|missing (?:auth|api key)|(?:log|sign) in again|please run \S*login/i
const SERVICE =
  /overloaded|service unavailable|bad gateway|gateway timeout|internal server error|ECONNREFUSED|ECONNRESET|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|could not resolve host|fetch failed|network (?:error|is unreachable)|stream disconnected|error sending request/i
/** A number alone can be anything, so it counts only next to a word that makes it a status. */
const STATUS = /\b(?:status|error|http)(?: code)?:? ?(4\d\d|5\d\d)\b/i

/** A longer wait than any allowance has is a time that was misread. */
const LONGEST = 40 * 24 * 60 * 60 * 1000

/**
 * When a limit ends, as a field. A date that has passed or that is too far is left out, because it
 * would be a mistake of ours.
 */
export function untilOf(at: number, now = Date.now()): { until?: string } {
  return at > now && at - now < LONGEST ? { until: new Date(at).toISOString() } : {}
}

/** What an HTTP status says about the client, or undefined when it is about the request. */
export function problemOfStatus(status: number | undefined): ClientProblem | undefined {
  if (status === 401 || status === 403) return { kind: 'sign-in' }
  if (status === 402 || status === 429) return { kind: 'limit' }
  return status !== undefined && status >= 500 ? { kind: 'service' } : undefined
}

/**
 * What the words of an error say about the client, for one that gives no HTTP status. Only words
 * that leave no doubt count.
 */
export function problemOfText(text: string): ClientProblem | undefined {
  if (LIMIT.test(text)) return { kind: 'limit' }
  if (SIGN_IN.test(text)) return { kind: 'sign-in' }
  if (SERVICE.test(text)) return { kind: 'service' }
  const status = STATUS.exec(text)?.[1]
  return problemOfStatus(status ? Number(status) : undefined)
}
