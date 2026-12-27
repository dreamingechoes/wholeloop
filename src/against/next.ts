// How a decision asks for its case, and remembers it (#528).
import { asksAgainst } from '../run/clients.js'
import { caseInView, type Option } from '../state/opposing-case.js'
import type { RunState } from '../state/run-state.js'
import { recordCommand } from './prompt.js'

/**
 * What comes before the question to the person, with decision-against on. Once for each decision, also
 * when its reader failed, because nobody should wait twice for advice.
 */
export function caseFirst(
  root: string,
  store: string,
  { slug, cases }: Pick<RunState, 'slug' | 'cases'>,
  options: readonly Option[],
): string {
  if (!asksAgainst(root, store) || cases?.some(({ decided }) => !decided)) return ''
  const command = recordCommand(options[0] ?? 'go', slug)
  return `ask for the case against the option that you would recommend with ${command} --against <${options.join('|')}>, show it as it is, and then `
}

/** For the record of a decision: the option that the person had read a case against. */
export const caseRead = ({ cases }: Pick<RunState, 'cases'>): { against?: Option } => {
  const read = caseInView(cases)
  return read ? { against: read.option } : {}
}
