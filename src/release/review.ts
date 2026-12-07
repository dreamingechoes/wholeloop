// What the release notes can say about the criteria wl did not verify (#98): whether the reviewer
// ticked them in the pull request, and evidence a teammate can read without the work folder.
// Pure, so the text is tested; reading the body is the release command's job.
import type { CriterionResult } from '../state/events.js'

export interface Confirmation {
  text: string
  confirmed: boolean
  /** Why a criterion counts as not confirmed when the box could not be read. */
  reason?: string
}

const REVIEWER = '### For the reviewer'

/**
 * Each open criterion, ticked or not under "For the reviewer" in the pull request body that wl pr
 * wrote. A criterion missing from the body, or a body gh did not return, is not confirmed: the
 * notes never claim a check that cannot be shown.
 */
export function confirmations(open: CriterionResult[], body: string | null): Confirmation[] {
  if (body === null)
    return open.map(({ text }) => ({
      text,
      confirmed: false,
      reason: 'the pull request body could not be read',
    }))
  const start = body.indexOf(REVIEWER)
  const section = start < 0 ? '' : body.slice(start + REVIEWER.length).split(/\n#{1,3} /)[0]
  const boxes = new Map<string, boolean>()
  for (const line of section?.split('\n') ?? []) {
    const box = /^- \[([ xX])\] (.*)$/.exec(line.trim())
    if (box?.[2]) boxes.set(box[2], box[1] !== ' ')
  }
  return open.map(({ text }) => {
    const found = [...boxes].find(([line]) => line === text || line.startsWith(`${text} — `))
    return found
      ? { text, confirmed: found[1] }
      : { text, confirmed: false, reason: 'it is no longer in the pull request body' }
  })
}

/**
 * A command kept in the spec's folder is not committed (#6), so its path means nothing to a
 * teammate; it is named by what it is instead.
 */
export function readableEvidence(evidence: string): string {
  return evidence.replace(/command (["`])(.*?)\1/g, (whole, _quote, command: string) =>
    command.includes('.wholeloop/work/') ? 'a check script kept with the spec' : whole,
  )
}

/**
 * Verified criteria, with those that shared one command's run listed together under its
 * evidence, instead of pointing at each other by number. A group lists one criterion per line:
 * joined into one line, a criterion with a semicolon of its own could not be told apart (#120).
 */
export function verifiedLines(criteria: CriterionResult[]): string[] {
  const groups: { texts: string[]; evidence: string; index: number }[] = []
  criteria.forEach((criterion, index) => {
    if (criterion.status !== 'passed') return
    const shared = /^command .*: same result as criterion (\d+)$/.exec(criterion.evidence)
    const earlier = shared && groups.find((group) => group.index === Number(shared[1]) - 1)
    if (earlier) earlier.texts.push(criterion.text)
    else groups.push({ texts: [criterion.text], evidence: criterion.evidence, index })
  })
  return groups.flatMap((group) => {
    const evidence = readableEvidence(group.evidence)
    if (group.texts.length === 1) return [`- ${group.texts[0]} — ${evidence}`]
    const ran = /^(.*?) (exited .*)$/.exec(evidence)
    return [
      ran ? `- Verified by ${ran[1]}, which ${ran[2]}:` : `- Verified together, ${evidence}:`,
      ...group.texts.map((text) => `  - ${text}`),
    ]
  })
}
