// What a goal says, and what keeps it from being agreed (#604). It reads the text and the bindings, and
// never runs anything, so the command and the tests judge the same words.
import type { goalTerms } from '../contracts/goal.js'
import type { Value } from '../contracts/schema.js'
import { sha256 } from '../install/files.js'
import type { Binding } from '../integrations/bindings.js'
import { type MetricBinding, readableMetric } from '../metrics/bindings.js'
import { metricName } from '../metrics/plan.js'
import { metricValue, parseTarget, TARGET_FORMS } from '../metrics/value.js'
import { criterionLines, type MetricCheck, parseSuccessCriterion } from '../plan/criteria.js'
import { isEmpty, parseSpec, placeholderLine, placeholderProblem } from '../plan/spec.js'
import type { MetricDefinition } from '../state/events.js'

export const GOAL_SECTIONS = ['Goal', 'Measure', 'Guardrails', 'Limits'] as const
const READS = ['on each commit', 'after each release'] as const
type GoalTerms = Value<typeof goalTerms>
type GoalRead = GoalTerms['read']

const LINE = '- [ ] <what is true then> — checked by metric "<name>" at most <number>'
const bindLine = (name: string) => `wl config bind metric.${name} command "<command>"`

/** A field of a section, such as Attempts: 5, with or without a list mark or bold letters. */
function field(section: string, name: string): string | undefined {
  const found = new RegExp(`^[\\s*_-]*${name}[*_]*:[*_]*[ \\t]*(.*)$`, 'im').exec(section)
  return found?.[1]?.replace(/[\s.*_]+$/, '')
}

const day = (now: number) => new Date(now).toISOString().slice(0, 10)
const isDay = (text: string) => {
  const at = new Date(`${text}T00:00:00.000Z`)
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(text) && !Number.isNaN(at.getTime()) && day(at.getTime()) === text
  )
}

/** The last day counts whole. */
export const isPast = (until: string, now: number) => day(now) > until

/** Which way is better, from the form of the target. */
export const lessIsBetter = (target: string) =>
  ['at most', 'down'].includes(parseTarget(target)?.direction ?? '')

function targetProblem(name: string, target: string): string | null {
  const parsed = parseTarget(target)
  return !parsed || parsed.direction === 'over'
    ? `${name} has a target that wl cannot read: "${target}". It reads ${TARGET_FORMS}.`
    : null
}

/** Why this binding cannot give the number, and what to do. */
function bindingProblem(name: string, binding: Binding | undefined, read: GoalRead | undefined) {
  if (!binding || !readableMetric(binding))
    return binding && binding.channel !== 'none'
      ? `metric.${name} is bound to a ${binding.channel} that gives no number. Bind it with ${bindLine(name)}.`
      : `metric.${name} is not bound, so nothing can read it. Bind it with ${bindLine(name)}.`
  if (read === 'on each commit' && binding.channel !== 'command')
    return `metric.${name} is read by ${binding.channel === 'person' ? 'a person' : 'a tool'}, and a commit needs a command that measures its files. Write "Read: after each release", or bind a command with ${bindLine(name)}.`
  return null
}

function definitionOf(check: MetricCheck, binding: MetricBinding): MetricDefinition {
  return {
    metric: metricName(check.name),
    target: check.target,
    window: null,
    closingRule: null,
    plannedBaseline: null,
    binding,
  }
}

/** The terms of a goal, or null with every problem that it has. */
export function readGoal(
  text: string,
  bindings: readonly Binding[],
  now: number,
): { terms: GoalTerms | null; problems: string[] } {
  const { sections } = parseSpec(text)
  const problems: string[] = []
  const section = (name: (typeof GOAL_SECTIONS)[number]) => {
    const body = sections.get(name) ?? ''
    const line = placeholderLine(body)
    if (line) problems.push(placeholderProblem(name, line))
    return body
  }
  const goal = section('Goal').replace(/\s+/g, ' ').trim()
  if (!goal) problems.push('Say in ## Goal what should be true, and why it is worth the attempts.')

  const measure = section('Measure')
  const written = field(measure, 'Read')
  const read = READS.find((form) => form === written?.toLowerCase())
  if (!read)
    problems.push(
      `Say in ## Measure when the number means something: "Read: ${READS[0]}" for what a command measures in the code, or "Read: ${READS[1]}" for what people do with it.`,
    )
  const definition = (line: string, what: string) => {
    const checks = parseSuccessCriterion(line)?.checks ?? []
    const [check] = checks
    if (check?.kind !== 'metric' || checks.length > 1) {
      problems.push(
        `${what} needs one number: ${JSON.stringify(line)}. End the line with — checked by metric "<name>" at most <number>.`,
      )
      return null
    }
    const name = metricName(check.name)
    const binding = bindings.find(({ point }) => point === `metric.${name}`)
    const wrong = [targetProblem(name, check.target), bindingProblem(name, binding, read)].filter(
      (problem) => problem !== null,
    )
    problems.push(...wrong)
    return wrong.length || !binding || !readableMetric(binding)
      ? null
      : definitionOf(check, binding)
  }
  const [first, ...others] = criterionLines(measure)
  if (!first)
    problems.push(
      `A goal needs a number that wl can read. Add one line to ## Measure: ${LINE}. Bind its metric with ${bindLine('<name>')}.`,
    )
  if (others.length)
    problems.push(
      'One number decides, so ## Measure takes one line. Move the others to ## Guardrails.',
    )
  const measured = first ? definition(first, 'The measure') : null
  const gain = metricValue(field(measure, 'Smallest gain') ?? '')
  if (!gain || gain.value <= 0)
    problems.push(
      'Say in ## Measure what is worth a change, in the unit of the measure, such as "Smallest gain: 5".',
    )

  const guards = section('Guardrails')
  const lines = criterionLines(guards)
  if (!lines.length && !isEmpty(guards))
    problems.push(
      `Write each guardrail as a line of its own, or None: ${LINE.replace('at most <number>', 'at most 0')}.`,
    )
  const guardrails = lines.flatMap((line) => definition(line, 'A guardrail') ?? [])
  const names = [measured, ...guardrails].flatMap((known) => known?.metric ?? [])
  for (const name of new Set(names.filter((name, index) => names.indexOf(name) !== index)))
    problems.push(`${name} is there twice. Keep one line for each metric.`)

  const limits = section('Limits')
  const attempts = field(limits, 'Attempts') ?? ''
  if (!/^[1-9]\d{0,3}$/.test(attempts))
    problems.push('Say in ## Limits how many attempts it can take, such as "Attempts: 5".')
  const until = field(limits, 'Until') ?? ''
  if (!isDay(until)) problems.push('Say in ## Limits the last day, such as "Until: 2027-02-01".')
  else if (isPast(until, now))
    problems.push(`${until} is in the past. Agree another last day in ## Limits.`)

  if (problems.length || !measured || !read || !gain) return { terms: null, problems }
  return {
    terms: {
      ...{ goal, measure: measured, guardrails, read, gain: gain.value },
      ...{ attempts: Number(attempts), until },
      ...(gain.unit ? { gainUnit: gain.unit } : {}),
    },
    problems,
  }
}

const digest = (value: unknown) => sha256(JSON.stringify(value))
/** What the person agrees: everything in the terms, so that a change of any of it is seen. */
export const termsHash = (terms: GoalTerms) => digest(terms)
/** Only what the number means. While it stays, the first number and the count of attempts do too. */
export const measureHash = ({ measure, guardrails, read, files }: GoalTerms) =>
  digest({ measure, guardrails, read, ...(files ? { files } : {}) })

/** What changed since the agreement, in the words of the document. */
export function changedTerms(agreed: GoalTerms, now: GoalTerms): string[] {
  const parts: Record<string, (terms: GoalTerms) => unknown> = {
    'the goal': ({ goal }) => goal,
    'how the measure is read': ({ measure, read }) => ({ binding: measure.binding, read }),
    'its target': ({ measure }) => [measure.metric, measure.target],
    'the guardrails': ({ guardrails }) => guardrails,
    'the smallest gain': ({ gain }) => gain,
    'the limits': ({ attempts, until }) => [attempts, until],
  }
  return [
    ...Object.entries(parts).flatMap(([name, part]) =>
      digest(part(agreed)) === digest(part(now)) ? [] : [name],
    ),
    // One agreed before they were recorded says nothing about them.
    ...(agreed.files && digest(agreed.files) !== digest(now.files ?? [])
      ? ['the files of the measure']
      : []),
  ]
}
