// A queued task without acceptance criteria can get a proposal of them (#546). Who wrote each one and
// who accepted it is read from the record, because the session that wrote them cannot say so.
import type { agreedCriteria } from '../contracts/policy.js'
import type { Value } from '../contracts/schema.js'
import type { RunEvent } from '../state/events.js'
import type { RunState } from '../state/run-state.js'
import { criterionLines, parseCriterion } from './criteria.js'
import { isEmpty, type Spec } from './spec.js'

type Agreed = Value<typeof agreedCriteria>
interface Proposed {
  criteria: string[]
  questions: string[]
  /** The readings that the plan chose. A yes accepts them too, so the person sees them. */
  assumed: string[]
}

/** One entry for each point of a list, also when its text goes on in the next line. */
const items = (section: string | undefined) =>
  (section ?? '')
    .replace(/(\S)[ \t]*\n[ \t]+(?![-*+] |\d+[.)] )(?=\S)/g, '$1 ')
    .split('\n')
    .map((line) => line.replace(/^\s*(?:[-*+]|\d+[.)])\s*(?:\[[ x]\]\s*)?/i, '').trim())
    .filter((line) => line && !isEmpty(line))

/** The criteria, the questions and the assumptions that a text has now. */
export const proposedIn = ({ sections }: Pick<Spec, 'sections'>): Proposed => ({
  criteria: criterionLines(sections.get('Acceptance criteria') ?? ''),
  questions: items(sections.get('Open questions')),
  assumed: items(sections.get('Assumptions')).map((line) => line.replace(/^Assumed:\s*/i, '')),
})

const YES = /^(?:yes|y|ok(?:ay)?|s[ií]|accept(?:ed)?|approved?|agreed)[.!]?$/i
const NO = /^(?:no|n|nope|refused?|reject(?:ed)?)[.!]?$/i

/**
 * What the person's words do with a proposal. Only a plain yes accepts it, and with an open question
 * a yes or a no can be the answer to the question.
 */
export function answerTo(text: string, asked: boolean): 'accepted' | 'refused' | 'changes' {
  if (asked) return 'changes'
  return YES.test(text.trim()) ? 'accepted' : NO.test(text.trim()) ? 'refused' : 'changes'
}

/** What the record says of the criteria so far, or null when the task had its own. Pure. */
export function proposalOf(events: readonly RunEvent[]) {
  const first = events[0]
  if (first?.type !== 'plan.started' || !first.criteria) return null
  const from = new Map<string, 'task' | 'answer'>()
  const accepted = new Set<string>()
  let shown: readonly string[] = []
  let waiting: { asked: boolean } | undefined
  let answered = false
  for (const event of events) {
    if (event.type === 'plan.checked' && event.proposed) {
      shown = event.proposed
      for (const line of shown) if (!from.has(line)) from.set(line, answered ? 'answer' : 'task')
    } else if (event.type === 'headless.stopped') {
      const { proposal } = event.stop
      waiting = proposal && { asked: proposal === 'question' }
    } else if (event.type === 'headless.replied' && waiting) {
      const said = answerTo(event.text ?? '', waiting.asked)
      if (said === 'accepted') for (const line of shown) accepted.add(line)
      if (said === 'changes') answered = true
      waiting = undefined
    } else if (event.type === 'plan.approved')
      for (const { text } of event.criteria?.lines ?? []) accepted.add(text)
  }
  return { from, accepted }
}

/** The criteria of a spec that nobody has accepted yet. */
export function unaccepted(events: readonly RunEvent[], spec: Pick<Spec, 'sections'>): string[] {
  const proposal = proposalOf(events)
  return proposal ? proposedIn(spec).criteria.filter((line) => !proposal.accepted.has(line)) : []
}

/**
 * Who agreed on each criterion that `wl` proposed. Undefined when the task had its own. It only
 * counts as the person when they accepted every line of it.
 */
export function agreedOn(
  events: readonly RunEvent[],
  spec: Pick<Spec, 'sections'>,
  accepted: NonNullable<Agreed['accepted']>,
): Agreed | undefined {
  const proposal = proposalOf(events)
  if (!proposal) return undefined
  // Words of the person that were given before count more than the policy that goes on with them.
  const lines = proposedIn(spec).criteria.map((text) => ({
    text,
    from: proposal.from.get(text) ?? ('task' as const),
  }))
  const byPerson = lines.every(({ text }) => proposal.accepted.has(text))
  return { accepted: accepted === 'policy' && byPerson ? 'person' : accepted, lines }
}

const WHO = {
  person: 'the person accepted them',
  policy: 'a policy accepted them after their review, and no person did',
  nobody: 'nobody accepted them, as the approvals setting allows',
}
/** A criterion without how it is checked. */
export const plain = (line: string) => parseCriterion(line)?.text ?? line

/** For the front matter of the spec, which has one line for each field. */
export const agreedField = ({ accepted }: Agreed) =>
  `proposed by wl, because the task had none. ${accepted ? `${WHO[accepted].charAt(0).toUpperCase()}${WHO[accepted].slice(1)}` : 'Nobody accepted them yet'}`

/** How the pull request says who wrote the criteria. */
export const agreedLine = ({ accepted, lines = [] }: Agreed) =>
  `The task had no acceptance criteria. wl proposed ${lines.length === 1 ? 'one' : lines.length || 'them'}, and ${accepted ? WHO[accepted] : 'nobody accepted them yet'}.`

/** Who wrote the criteria, with each criterion and whose words it comes from. */
export const agreedLines = (agreed: Agreed): string[] => [
  agreedLine(agreed),
  ...(agreed.lines ?? []).map(
    ({ text, from }) =>
      `- ${plain(text)}${from === 'answer' ? ' (from an answer of the person)' : ''}`,
  ),
]

/** The question that a proposal is for the person, and how they answer it. */
export function proposalStop(
  { slug, tracker }: Pick<RunState, 'slug' | 'tracker'>,
  { criteria, questions, assumed }: Proposed,
) {
  return {
    proposal: questions.length ? ('question' as const) : ('open' as const),
    message: [
      `Are these the criteria of “${tracker?.title ?? slug}”?`,
      ...criteria.map((line) => `- ${plain(line)}`),
      ...assumed.map((reading) => `Assumed: ${reading}`),
      ...questions.map((question) => `Not clear: ${question}`),
    ].join('\n'),
    next: `wl run ${slug} --reply "<${questions.length ? 'your answer, and what to change' : 'yes, or what to change'}>". Or leave the task out with wl drop ${slug} "<why>".`,
  }
}

/**
 * How a run ends when the person refused the criteria. It offers to change them or to leave the
 * work, and never builds with others.
 */
export const refusedStop = ({ slug, tracker }: Pick<RunState, 'slug' | 'tracker'>) => ({
  proposal: 'refused' as const,
  message: `You refused the criteria that wl proposed for “${tracker?.title ?? slug}”. Nothing was built.`,
  next: `wl run ${slug} --reply "<what to change>". Or write the criteria in the task and run wl drop ${slug} "<why>", so that it is taken again with them.`,
})

/** What a plan is told instead of keeping the criteria of the task. */
export const PROPOSE = [
  'The task has no acceptance criteria, so propose them. Read the task and the code that it is about.',
  'Write only what the task asks for, in as few criteria as it needs, each one checked by a test, a command or the running app. Leave out ideas of your own, and that the checks of the project pass, because wl runs them anyway.',
  "What neither the task nor the code says is not a criterion. When a wrong guess would build something else than the person wants, ask it under the spec's Open questions, in one plain sentence with the choices. For a detail, take the simplest reading and write it under Assumptions, where the person sees it too.",
].join(' ')

/** What the plan does with the person's words. They go first, and this stays apart from them. */
export const proposalReply = (said: 'accepted' | 'changes', slug: string, spec: string) =>
  said === 'accepted'
    ? `\nFrom wl, not the person: they accepted the spec as it is. Change nothing in it and run wl plan approve ${slug}.`
    : `\nFrom wl, not the person: these words are about the acceptance criteria that ${spec} proposes. Change them as the words say, write each decision in the section where it belongs, take what they answer out of Open questions, and keep every other criterion word for word. Then run wl plan check ${slug} and end the turn. Do not approve.`

/** A reviewer cannot tell a proposal from what was asked, and would hold nothing against it. */
export const PROPOSED_NOTE =
  'The item has no acceptance criteria. Those of the document are a proposal of wl. One that the item does not ask for is a problem, also when it is a good idea. What neither the item nor the code says is a question for the person.'
