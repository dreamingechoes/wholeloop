// Named points keep tool choices in the repository or user layer, outside the loop (#299).

import type { Config } from '../check/config.js'
import { readConfig } from '../check/config.js'
import type { clientToolBinding, integrationBinding } from '../contracts/integrations.js'
import type { Value } from '../contracts/schema.js'
import { didYouMean } from '../shared/suggest.js'
import { readUserConfig } from '../state/store.js'
import {
  TOOL_NAME,
  type ToolReading,
  toolArguments,
  validFields,
  validSelector,
} from './tool-value.js'

export type Binding = Value<typeof integrationBinding>
export type ClientToolBinding = Value<typeof clientToolBinding>

/**
 * Whether `wl` can check the call of this tool by itself. One without its arguments is only a name
 * for the person.
 */
export function isToolBinding(binding: Binding): binding is ClientToolBinding {
  return binding.channel === 'client-tool' && binding.tool !== undefined
}
export const FILE_POINTS = [
  'prd.import',
  'prd.publish',
  'tasks.track',
  'tasks.queue',
  'tasks.item',
  'tasks.comment',
  'tasks.move',
  'run.project',
  'run.agent',
  'notify.person',
  'board.publish',
  'errors.read',
] as const
/** What wl reads of each error. The last three are optional. */
const ERROR_FIELDS = ['id', 'title', 'count', 'firstSeen', 'people', 'location', 'url'] as const
const NAME = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/
const NAMED_POINTS = ['metric', 'flag', 'comms', 'maintenance', 'research', 'signals'] as const
const POINT = new RegExp(`^(${NAMED_POINTS.join('|')})\\.(.+)$`)

/** A place that a research can ask. The agent writes each query, so the binding holds no arguments. */
function researchBinding(
  point: string,
  name: string,
  given: string,
  text: string,
  about: string | undefined,
  tool: ToolReading | undefined,
  value: string | undefined,
): Binding | string {
  const channel = given === 'tool' ? 'client-tool' : given
  const source = text.trim()
  if (name === 'repository' || name === 'web')
    return `Every research has ${name} already. Choose another name, or leave it out with research-sources.`
  if (channel === 'none')
    return source ? 'The none channel takes no source.' : { point, channel, source }
  if (channel !== 'client-tool' && channel !== 'command' && channel !== 'person')
    return 'Use a tool, a command or a person for a source of research, or none to leave it out.'
  if (tool || value !== undefined)
    return 'A source of research takes no --args or --value, because each query is written for its question.'
  if (!source) return 'Give the command, tool or source for the channel.'
  if (channel === 'client-tool' && !TOOL_NAME.test(source)) return 'Name the tool as server.tool.'
  const purpose = about?.replace(/\s+/g, ' ').trim()
  if (!purpose) return 'Say what this source is for with --about "<what it knows>".'
  return { point, channel, source, about: purpose }
}

/**
 * A binding with everything that its point needs, or the reason why it is not valid, in words for
 * the person.
 */
export function bindingFor(
  point: string,
  channel: string,
  source: string,
  tool?: ToolReading,
  change?: string,
  value?: string,
  about?: string,
  repeatable?: boolean,
): Binding | string {
  const match = POINT.exec(point)
  if (!(FILE_POINTS as readonly string[]).includes(point) && !NAME.test(match?.[2] ?? '')) {
    // A point with a name of its own, such as metric.signup-rate, is known by its first part.
    const [family = '', ...name] = point.split('.')
    const own = name.length ? NAMED_POINTS.map((known) => [known, ...name].join('.')) : []
    const meant = NAMED_POINTS.some((known) => known === family)
      ? null
      : didYouMean(point, [...FILE_POINTS, ...own])
    return meant
      ? `Unknown integration point ${point}. ${meant}`
      : 'Use an integration point such as metric.signup-rate, flag.checkout or prd.import.'
  }
  if (
    change !== undefined &&
    (match?.[1] !== 'flag' || !change.includes('{flag}') || !change.includes('{percent}'))
  )
    return 'A flag change template needs {flag} and {percent}.'
  if (repeatable && (point !== 'tasks.comment' || channel !== 'command'))
    return '--repeatable belongs to the command of tasks.comment.'
  if (about !== undefined && match?.[1] !== 'research')
    return '--about belongs to a source of research, such as research.decisions.'
  if (match?.[1] === 'research')
    return researchBinding(point, match[2] ?? '', channel, source, about, tool, value)
  const template = change === undefined ? {} : { change: change.trim() }
  if (channel === 'tool') channel = 'client-tool'
  if (tool && channel !== 'client-tool') return '--args and --value belong to the tool channel.'
  if (
    value !== undefined &&
    (channel !== 'command' ||
      !['metric', 'flag'].includes(match?.[1] ?? '') ||
      !validSelector(value))
  )
    return 'A command metric or flag takes --value as a path such as $.count or a pattern starting with re:.'
  if (channel === 'none')
    return source.trim()
      ? 'The none channel takes no source.'
      : { point, channel, source: '', ...template }
  if (
    channel !== 'command' &&
    channel !== 'person' &&
    channel !== 'client-tool' &&
    channel !== 'repository-skill'
  )
    return 'The channel must be command, person, client-tool, repository-skill or none.'
  if (
    ['tasks.queue', 'tasks.item', 'tasks.comment', 'tasks.move'].includes(point) &&
    channel !== 'command'
  )
    return 'Use a command binding for the task queue, one task, tracker comments and card moves.'
  if (match?.[1] === 'maintenance') {
    if (channel !== 'command') return 'Use a command binding for a maintenance routine.'
    // wl maintain takes these words as its own steps.
    if (['show', 'start', 'dismiss'].includes(match[2] ?? ''))
      return 'Choose another name for the routine: show, start and dismiss are steps of wl maintain.'
  }
  // wl signals takes these words as its own steps.
  if (match?.[1] === 'signals' && ['show', 'send', 'start', 'dismiss'].includes(match[2] ?? ''))
    return 'Choose another name for the source: show, send, start and dismiss are steps of wl signals.'
  if ((point === 'run.project' || point === 'run.agent') && channel !== 'command')
    return `Use a command binding for ${point}, or none for local execution.`
  if (point === 'notify.person' && channel !== 'command')
    return 'Use a command binding for notify.person, or none to send nothing.'
  if (point === 'errors.read' && channel === 'repository-skill')
    return 'Use a command, a tool or a person for errors.read, or none to read nothing.'
  if (tool?.fields && (point !== 'errors.read' || !validFields(tool.fields, ERROR_FIELDS)))
    return `--fields belongs to errors.read. Give a JSON object from ${ERROR_FIELDS.join(', ')} to the name in the tool.`
  if (!source.trim()) return 'Give the command, tool or source for the channel.'
  if (
    channel === 'client-tool' &&
    (tool ||
      match?.[1] === 'metric' ||
      match?.[1] === 'flag' ||
      point === 'board.publish' ||
      point === 'errors.read')
  ) {
    if (!TOOL_NAME.test(source.trim())) return 'Name the tool as server.tool.'
    const args = tool && toolArguments(tool.args)
    if (!args || !tool || !validSelector(tool.value))
      return 'Give --args as a JSON object and --value as a path such as $.count or a pattern starting with re:.'
    return {
      point,
      channel,
      source: source.trim(),
      tool: {
        args: JSON.stringify(args),
        value: tool.value,
        ...(tool.fields ? { fields: tool.fields } : {}),
      },
      ...template,
    }
  }
  return {
    point,
    channel,
    source: source.trim(),
    ...template,
    ...(value === undefined ? {} : { value }),
    ...(repeatable ? { repeatable } : {}),
  }
}

/**
 * The bindings of one configuration. It throws when one is not valid, so that a typing mistake is
 * not taken for none.
 */
export function bindingsIn(config: Config | null): Binding[] {
  const bindings = config?.bindings
  if (bindings === undefined) return []
  if (!bindings || typeof bindings !== 'object' || Array.isArray(bindings))
    throw new Error('bindings must be an object keyed by integration point.')
  return Object.entries(bindings).map(([point, entry]) => {
    const binding = bindingFor(
      point,
      typeof entry?.channel === 'string' ? entry.channel : '',
      typeof entry?.source === 'string' ? entry.source : '',
      entry?.tool === undefined
        ? undefined
        : {
            args: typeof entry?.tool?.args === 'string' ? entry.tool.args : '',
            value: typeof entry?.tool?.value === 'string' ? entry.tool.value : '',
            ...(entry?.tool?.fields === undefined ? {} : { fields: entry.tool.fields }),
          },
      entry?.change === undefined
        ? undefined
        : typeof entry.change === 'string'
          ? entry.change
          : '',
      entry?.value === undefined ? undefined : typeof entry.value === 'string' ? entry.value : '',
      typeof entry?.about === 'string' ? entry.about : undefined,
      entry?.repeatable === true,
    )
    if (typeof binding === 'string') throw new Error(`${point}: ${binding}`)
    const recipe = entry?.recipe
    if (
      (point === 'run.project' || point === 'run.agent') &&
      typeof recipe === 'string' &&
      NAME.test(recipe) &&
      binding.channel === 'command'
    )
      return { ...binding, recipe }
    return binding
  })
}

/** The configuration with this binding in the place of the earlier one. It writes nothing. */
export function withBinding(config: Config | null, { point, ...binding }: Binding): Config {
  return {
    ...config,
    bindings: { ...(config?.bindings as object | undefined), [point]: binding },
  }
}

/**
 * The binding that counts for each point. The one of the person wins, because the tools are theirs.
 */
export function effectiveBindings(store: string, repository: Config | null): Binding[] {
  return [
    ...new Map(
      [...bindingsIn(repository), ...bindingsIn(readUserConfig(store))].map((binding) => [
        binding.point,
        binding,
      ]),
    ).values(),
  ].sort((a, b) => a.point.localeCompare(b.point))
}

/**
 * The binding that counts for each point of a repository, read from the disk. The one of the person
 * wins, because the tools are theirs.
 */
export const resolveBindings = (root: string, store: string) =>
  effectiveBindings(store, readConfig(root))
