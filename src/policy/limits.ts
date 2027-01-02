// Which limits of a policy are a wall and which one is not (#791). The grant, the policy, the cost and the page
// say it with these words, so that a person knows the most that something can use, or that nobody can say it.
import { ADAPTERS } from '../../adapters/index.js'
import { factorySetting } from '../factory/settings.js'
import { factoryClients } from '../factory/work.js'
import { anglePlan, buildGate, qaPlan, reviewsOn, specAngles, specGate } from '../run/clients.js'
import { count } from '../shared/count.js'
import { CliError } from '../shared/errors.js'
import type { Policy } from './policy.js'

interface Place {
  root: string
  store: string
  env: NodeJS.ProcessEnv
}

/** What can be more than the tokens of a limit, in the same order as the limit: a change and a day. */
type TokensHeld =
  | { word: 'passed by at most'; run: number; day: number }
  | { word: 'looked at between answers' }
  | { word: 'looked at between turns' }

/** The answer that passes the limit, and the one that its client can begin before it ends. */
const ANSWERS = 2

/** The output tokens of nine small changes with quality assurance and a review, from a task to its draft (#749). */
const MEASURED = [14_317, 18_583, 22_588, 23_410, 34_365, 37_194, 54_707, 59_853, 81_659]

/** Who can work for a policy, and how many of them at once in one change. */
function workers({ root, store, env }: Place, policy: Pick<Policy, 'until' | 'reserved'>) {
  const clients = new Set(factoryClients({ root, store, io: { env }, options: {} }, policy))
  let atOnce = 1
  const reads = (choices: readonly { client: string }[], parallel: number) => {
    for (const { client } of choices) clients.add(client)
    atOnce = Math.max(atOnce, Math.min(choices.length, parallel))
  }
  const gate = buildGate(root, store, env)
  if (gate?.angles.length || reviewsOn(root, store)) {
    const { angles, parallel } = anglePlan(root, store, env)
    reads(
      angles.map(({ choice }) => choice),
      parallel,
    )
  }
  if (specGate(root, store, env)) {
    const { angles, parallel } = specAngles(root, store, env)
    reads(
      angles.map(({ choice }) => choice),
      parallel,
    )
  }
  if (gate?.qa) {
    const { choice, tests, readers, parallel } = qaPlan(root, store, env)
    // Each reader answers for each criterion, and nobody knows how many criteria there will be.
    reads([tests, ...Array.from({ length: Math.max(readers, parallel) }, () => choice)], parallel)
  }
  return { clients: [...clients], atOnce }
}

/**
 * What the person has to know before they give a policy whose tokens stop most changes of the flow that they
 * chose. Nothing when at least half of the measured ones fit.
 */
export function shortLines(
  { root, store, env }: Place,
  { until, tokens }: Pick<Policy, 'until' | 'tokens'>,
): string[] {
  if (until === 'planned') return []
  const gate = buildGate(root, store, env)
  if (!gate?.qa || !gate.angles.some(({ minimum }) => minimum > 0)) return []
  const over = MEASURED.filter((used) => used > tokens.run).length
  return over * 2 > MEASURED.length
    ? [
        `With quality assurance and a review, ${over} of ${MEASURED.length} small changes that were measured used more than ${count(tokens.run)} output tokens, so most of the work will probably stop before its end. Give each change more with --tokens, or choose a lighter flow.`,
      ]
    : []
}

/** How the tokens of a policy are held, with the clients and the way of working that are chosen now. */
export function tokensHeld(place: Place, policy: Pick<Policy, 'until' | 'reserved'>): TokensHeld {
  let found: ReturnType<typeof workers>
  try {
    found = workers(place, policy)
  } catch (error) {
    // What cannot be chosen yet has its own message, and a number for it would be invented.
    if (error instanceof CliError) return { word: 'looked at between turns' }
    throw error
  }
  const adapters = found.clients.map((client) => ADAPTERS[client])
  if (!adapters.length || adapters.some((adapter) => !adapter?.readSession))
    return { word: 'looked at between turns' }
  const answers = adapters.map((adapter) => adapter?.headless.longestAnswer)
  if (answers.some((longest) => longest === undefined)) return { word: 'looked at between answers' }
  const run = Math.max(...answers.map((longest) => longest ?? 0)) * ANSWERS * found.atOnce
  const tasks = factorySetting(place.root, place.store, 'factory-parallel')
  return { word: 'passed by at most', run, day: run * tasks }
}

/** How the tokens of a day are held, in the few words that fit after their number. */
export const tokensWord = (held: TokensHeld): string =>
  held.word === 'passed by at most' ? `${held.word} ${count(held.day)}` : held.word

/** What is a wall and what is not, for who reads the limits of a policy. */
export function heldLine(held: TokensHeld): string {
  const tokens =
    held.word === 'passed by at most'
      ? `The tokens can be passed by at most ${count(held.run)} in a change and ${count(held.day)} in a day.`
      : `The tokens are ${held.word}: one ${held.word === 'looked at between answers' ? 'answer' : 'turn'} can pass them, and nobody knows by how much.`
  return `Held: the attempts, the lines, the runs and the time of each turn. ${tokens}`
}
