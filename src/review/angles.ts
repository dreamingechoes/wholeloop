// The questions a change is reviewed with (#519). Each one goes to a reviewer of its own, because a
// reviewer with one question has nothing larger to weigh a small problem against.
import { createHash } from 'node:crypto'

export interface Angle {
  name: string
  /** One line for the person who chooses. */
  about: string
  /** The whole question, in Markdown. */
  question: string
  source: 'built-in' | 'repository' | 'user'
  file?: string
  /**
   * The files that it looks at, and it is left out of a change that touches none. For a plan, the
   * difficulties that it is for.
   */
  when?: string[]
  client?: string
  model?: string
  /** The score that a build needs from it, when builds have a minimum. */
  minimum?: number
}

const ABOUT: Record<string, string> = {
  correctness: 'Does what was asked, also for inputs that no test tries, and nothing else',
  security: 'Lets nobody do or see something that they should not',
  guidelines: 'Follows the written rules and the habits of the repository',
  tests: 'Has tests that would fail if the behaviour were wrong',
  performance: 'Does no more work than it needs',
  simplicity: 'Repeats nothing that exists and leaves nothing unused',
}
const BUILT_IN: Record<string, string> = {
  correctness: `Does the change do what its description says, and nothing else?

- Compare each requirement with the code that should meet it. Try inputs that no test tries: empty, repeated, very long, missing, or in another order.
- Follow each changed function to the places that use it. Look for one that still expects the earlier behaviour.
- Look for behaviour that was added, renamed or removed and that nobody asked for.
- Look at what happens when something fails: an error that is hidden, or work that stays half done.`,
  security: `Can the change let somebody do or see something that they should not?

- Follow each value that comes from outside, such as a request, a file, an argument or a page. Look for one that reaches a query, a command, a path, a template or a redirect without being checked.
- Look for an action or a record that the change makes available without checking who asks for it. Compare it with how the code next to it checks.
- Look for a secret, a token or personal data that is written to a log, an error, a response or a file.
- Name the input or the person that causes the problem. Without one, it is not a finding.`,
  guidelines: `Does the change follow the written rules of this repository, and the way it already does the same thing?

- Read each file on the rules line, and the code next to the change.
- For a broken rule, name the file that has it and say what it asks for.
- For a habit of the code, name two places that already do it in another way.
- Leave out what a formatter or a linter reports, and preferences that no rule states.`,
  tests: `Would the tests of the change fail if its behaviour were wrong?

- For each test that was added or changed, think of a small mistake in the code that it should catch, and follow it. Look for a test that would still pass.
- Look for one that compares a value with itself, that checks only a copy, or that never reaches its assertion.
- Look for a requirement of the description, or an error that the change handles, that no test covers.
- A test that is only written in another style is not a finding.`,
  performance: `Does the change do more work than it needs, at the size of data that this code really sees?

- Look for work repeated for each item, such as a query, a request, a file read or a sort inside a loop, when once would do.
- Look for a loop over the same data inside another, and for a whole list that is read to use one part of it.
- Look for something that grows and that nothing ever empties.
- Say which data makes it slow, and how large it gets here. Without that, it is not a finding.`,
  simplicity: `Could the change be smaller and still do the same?

- Look for code that writes again something this repository already has. Name the file and the function.
- Look for code that nothing uses, a parameter that always has the same value, and a case that cannot happen.
- Look for an abstraction with one user.
- Something that you would only have written in another way is not a finding.`,
}

export const ANGLE_NAMES = Object.keys(BUILT_IN)
export const DEFAULT_ANGLES = 'correctness,security,guidelines,tests'
/** More questions than this cost more than another person reading the change. */
export const MAX_ANGLES = 8
/** The best score there is, so nobody can ask for more. */
export const MAX_MINIMUM = 10

/**
 * How many times a build is corrected before the person decides. Each one is a build and a review
 * that they pay for.
 */
export const DEFAULT_ROUNDS = 3

/** An angle that comes with wl, by its name. */
export const angleNamed = (name: string): Angle | null =>
  Object.hasOwn(BUILT_IN, name)
    ? { name, about: ABOUT[name] ?? '', question: BUILT_IN[name] ?? '', source: 'built-in' }
    : null

/**
 * What identifies the text of a question, so that an answer to an older one does not count for a
 * new one.
 */
export const questionHash = ({ question }: Pick<Angle, 'question'>) =>
  createHash('sha256').update(question).digest('hex').slice(0, 16)

/** Narrow only shipped questions. A project question always belongs to its author. */
export function codeQuestion(angle: Angle): Angle {
  if (angle.source !== 'built-in') return angle
  if (angle.name === 'correctness')
    return {
      ...angle,
      question:
        'Which hidden errors can this code introduce? Follow callers, error handling, boundary inputs and concurrent updates.',
    }
  if (angle.name === 'tests')
    return {
      ...angle,
      question:
        'Are the tests reliable and maintainable? Look for leaked state, timing assumptions and dependencies on execution order.',
    }
  return angle
}
