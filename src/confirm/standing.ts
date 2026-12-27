// What the person said about the criteria that only they can check. Their word is about the files they
// saw, so it stops counting when the files change.
import type { headlessStop } from '../contracts/headless.js'
import type { Value } from '../contracts/schema.js'
import { checkedByPerson, criterionLines, parseCriterion } from '../plan/criteria.js'
import { parseSpec } from '../plan/spec.js'
import { checkedTree, type RunState } from '../state/run-state.js'

type Checked = Pick<RunState, 'lastCheck' | 'confirmations'>
type Stop = Value<typeof headlessStop>

/** Whether the person said that a criterion is met on the files of the last check. */
export function confirmed(run: Checked, line: string) {
  const { lastCheck: last, confirmations } = run
  const said = confirmations?.find(({ criterion }) => criterion === line)
  return last && said?.tree && checkedTree(last, said.tree) ? said : undefined
}

/** The criteria of an approved spec that the last check left to the person, with what they said. */
export function personCriteria(run: Checked, spec: string) {
  const left = new Set(
    run.lastCheck?.criteria?.flatMap(({ status, text }) => (status === 'person' ? [text] : [])),
  )
  if (!left.size) return []
  const lines = criterionLines(parseSpec(spec).sections.get('Acceptance criteria') ?? '')
  return lines.flatMap((line) => {
    const parsed = parseCriterion(line)
    if (!parsed || !checkedByPerson(parsed) || !left.has(parsed.text)) return []
    const said = confirmed(run, line)
    return [{ line, text: parsed.text, met: said?.met, note: said?.note }]
  })
}

const quoted = (text: string) =>
  /["$`\\!]/.test(text) ? `'${text.replaceAll("'", "'\\''")}'` : `"${text}"`

/** What to look at, with the command that records it. */
export function criteriaLeft(slug: string, criteria: NonNullable<Stop['criteria']>) {
  const texts = criteria.map(({ criterion }) => parseCriterion(criterion)?.text ?? criterion)
  return {
    message: `Look at ${texts.length === 1 ? 'this, and say if it is' : 'these, and say if each one is'} met: ${texts.join('; ')}`,
    next: `${criteria
      .map(({ criterion }) => `wl confirm ${slug} ${quoted(criterion)} --note "<what you saw>"`)
      .join('; ')} (with --not-met when it is not)`,
    criteria,
  }
}

/** What stops a run at its criteria for the person: the ones not met first, as they need a change. */
export function criteriaStop(
  slug: string,
  criteria: ReturnType<typeof personCriteria>,
  /** Words resume a build. Committed work changes only for a finding. */
  committed = false,
): Pick<Stop, 'message' | 'next' | 'criteria'> | null {
  const unmet = criteria.filter(({ met }) => met === false)
  if (unmet.length)
    return {
      message: `The person said that this is not met: ${unmet.map(({ text, note }) => `${text} (${note})`).join('; ')}.`,
      next: committed
        ? `Record what to change with wl policy review ${slug} --finding "<finding>".`
        : `Say what to change with wl run ${slug} --reply "<answer>".`,
      criteria: unmet.map(({ line }) => ({ criterion: line, met: false })),
    }
  const open = criteria.filter(({ met }) => met === undefined)
  return open.length
    ? criteriaLeft(
        slug,
        open.map(({ line }) => ({ criterion: line })),
      )
    : null
}

/** The person has said what a stopped run waited for, so it can go on without another command. */
export function criteriaSettled(run: Checked, stop: Stop | undefined) {
  if (!stop?.criteria?.length) return false
  const now = stop.criteria.map(({ criterion, met }) => ({
    before: met,
    met: confirmed(run, criterion)?.met,
  }))
  return (
    now.every(({ met }) => met) || now.some(({ met, before }) => met === false && before !== false)
  )
}
