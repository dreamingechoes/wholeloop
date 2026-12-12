// A refused rehearsal reaches the person on the pull request, where they review and merge (#276).
// Every wl output already told the session to report it, and sessions still left it out of
// their reply, so the one place the person always reads carries it.
import { criterionLines } from '../plan/criteria.js'
import { parseSpec, SUCCESS } from '../plan/spec.js'
import { gh } from '../shared/gh.js'
import type { RehearsalGap, RunEvent } from '../state/events.js'

/** The comment for a refusal: the reason, the Success lines to check by hand, and the way in. */
export function refusalComment(reason: string, specText: string, access: string): string {
  const lines = criterionLines(parseSpec(specText).sections.get(SUCCESS) ?? '')
  return [
    `**Success checks not rehearsed: ${reason}.**`,
    '',
    lines.length
      ? 'wl could not run them on the preview. Check these by hand before merging:'
      : 'The spec has no Success checks to check by hand.',
    ...(lines.length ? ['', ...lines.map((line) => `- ${line}`)] : []),
    '',
    `To let wl rehearse them, ${access}`,
  ].join('\n')
}

/** The line a session ends its reply with, quoted in the refusal's next step. */
export const replyLine = (reason: string, url: string | undefined) =>
  `Success checks were not rehearsed: ${reason}. Check them${url ? ' on the preview' : ''} before merging${url ? `: ${url}` : ''}.`

/** Whether this refusal was already commented on the same head, so a retry does not repeat it. */
export const alreadyCommented = (
  events: readonly RunEvent[],
  reason: RehearsalGap,
  head: string | null,
) =>
  events.some(
    (event) =>
      event.type === 'rehearse.refused' &&
      event.commented &&
      event.reason === reason &&
      (event.head ?? null) === head,
  )

/** Whether an earlier refusal was commented, so a rehearsal that runs reports on it too. */
export const refusalCommented = (events: readonly RunEvent[]) =>
  events.some((event) => event.type === 'rehearse.refused' && event.commented)

/** Posts a comment on the pull request; false when gh fails, which the caller reports. */
export function comment(cwd: string, env: NodeJS.ProcessEnv, url: string, body: string): boolean {
  try {
    gh(cwd, env, ['pr', 'comment', url, '--body', body], 30_000)
    return true
  } catch {
    return false
  }
}
