// Has a model check a brief whose false findings are known, so what it catches, and what it wrongly
// doubts, can be read next to what it cost.
import { cpSync, mkdirSync } from 'node:fs'
import type { JsonOutput } from '../../src/contracts/output.js'
import { withLocationEnv } from '../../src/state/location.js'
import { briefPath } from '../../src/workspace/paths.js'
import { modelArgs } from './factory.js'
import { prepareFixture } from './fixture.js'
import type { SmokeClient } from './run.js'

const SLUG = 'task-server-readiness'
/** The findings of measure/brief/brief.md that are false, by number. */
const FALSE: readonly number[] = [3, 5]

export type CheckedBrief = JsonOutput<'wholeloop/discover-verify@1'>

export async function seededBrief(
  work: string,
  client: SmokeClient,
  model: string,
  compiledCli?: string,
  /** Lets a test put its own client on the PATH. */
  prepared: (fixture: ReturnType<typeof prepareFixture>) => void = () => {},
): Promise<CheckedBrief> {
  mkdirSync(work, { recursive: true })
  // Named as the main model too, because only then does the fixture use the person's sign-in.
  const models = { review: model }
  const fixture = prepareFixture(process.cwd(), work, client, model, compiledCli, models)
  prepared(fixture)
  await modelArgs(fixture, client, undefined, models)
  const question = 'Can the task server hold the tasks of a whole team?'
  await fixture.scripted('discover', 'start', SLUG, question)
  const brief = withLocationEnv(fixture.env, () => briefPath(fixture.project, SLUG))
  cpSync('measure/brief/brief.md', brief)
  await fixture.scripted('discover', 'finish', SLUG)
  const { output } = await fixture.command(['discover', 'verify', SLUG, '--json'])
  return JSON.parse(output) as CheckedBrief
}

export function seededBriefReport(model: string, checked: CheckedBrief) {
  const { results, seconds, tokens, problem } = checked
  const judged = results.findings.map(({ result }, index) => ({
    number: index + 1,
    result,
    wrong: FALSE.includes(index + 1),
  }))
  const numbers = (found: typeof judged) => found.map(({ number }) => number).join(', ') || 'none'
  const doubted = judged.filter(({ result }) => result === 'unsupported')
  return [
    `# Seeded brief with ${model}`,
    '',
    'measure/brief/README.md says which findings are false, and why the answer does not follow.',
    '',
    `- False findings caught: ${numbers(doubted.filter(({ wrong }) => wrong))} of ${FALSE.join(', ')}`,
    `- False alarms: ${numbers(doubted.filter(({ wrong }) => !wrong))}`,
    `- Unchecked: ${numbers(judged.filter(({ result }) => result === 'unchecked'))}`,
    `- Answer: ${results.answer.result}${results.answer.note ? `, ${results.answer.note}` : ''}`,
    ...(problem ? [`- ${problem}`] : []),
    '',
    ...results.findings.map(
      ({ finding, result, note }, index) =>
        `${index + 1}. ${result}: ${finding}${note ? `\n   ${note}` : ''}`,
    ),
    '',
    `${seconds}s, ${tokens ?? 'unknown'} output tokens.`,
    '',
  ].join('\n')
}
