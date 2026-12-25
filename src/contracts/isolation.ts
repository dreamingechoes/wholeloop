// What a trial of an environment found (#610). It names each limit, and never what it was tried with.
import { array, boolean, literal, object, oneOf, optional, string } from './schema.js'
import { strings } from './shared.js'

export const isolationLine = object({
  where: oneOf('turns', 'checks'),
  limit: oneOf('files', 'records', 'variables', 'addresses', 'service', 'sign-in', 'network'),
  passed: boolean,
  detail: string,
  /** Nothing got through, and it can still keep a turn from working. */
  warning: optional(literal(true)),
})
export const isolationTrial = object({
  at: string,
  /** The environment of the turns and the one of their checks, as their bindings name them. */
  environment: string,
  checks: string,
  /** The clients whose turns were tried. */
  clients: strings,
  /** The bindings, their images and their clients. With others, the result says nothing. */
  how: string,
  passed: boolean,
  lines: array(isolationLine),
})
