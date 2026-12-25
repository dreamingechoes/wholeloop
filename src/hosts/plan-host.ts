// What publishing a plan needs from a code host: one milestone and its issues. The host keeps the
// text, and wl finds its own items there by the mark inside it.
import { withoutSecrets } from '../shared/secrets.js'

export interface HostItem {
  number: number
  title: string
  body: string
  url: string
}
export interface HostText {
  title: string
  body: string
}

export interface PlanHost {
  project(): { url: string; public: boolean }
  /** Open and closed ones, because both keep their title taken. */
  milestones(): HostItem[]
  createMilestone(text: HostText): HostItem
  updateMilestone(number: number, text: HostText): void
  milestoneIssues(milestone: number): HostItem[]
  /** Null when the host says that there is no such issue. */
  issue(number: number): HostItem | null
  createIssue(text: HostText & { milestone?: number }): HostItem
  /** Everything that changed since a moment, with what was created a second ago. */
  issuesSince(moment: Date): HostItem[]
  updateIssue(number: number, text: HostText): void
}

const stderrOf = (error: unknown) => String((error as { stderr?: unknown }).stderr ?? '')

/** The host answered that the item does not exist, which is not the same as not answering. */
export const notFound = (error: unknown) => /\b(?:HTTP )?(?:404|410)\b/.test(stderrOf(error))

/** The cause in one line. An answer of the host can quote a credential. */
export function hostFailure(error: unknown, env: NodeJS.ProcessEnv): string {
  const said = stderrOf(error).trim().split('\n').filter(Boolean).at(-1)
  const own = error instanceof Error ? error.message.split('\n')[0] : undefined
  return withoutSecrets(said ?? own ?? 'no answer', env)
}

/** An answer without these fields cannot be recorded as something that exists. */
export function hostItem(raw: {
  number?: unknown
  title?: unknown
  body?: unknown
  url?: unknown
}): HostItem {
  const { number, title, body, url } = raw
  if (!Number.isSafeInteger(number) || typeof title !== 'string' || typeof url !== 'string')
    throw new Error('The code host returned an incomplete item.')
  return { number: number as number, title, body: typeof body === 'string' ? body : '', url }
}
