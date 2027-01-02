// What a recipe writes in the settings once its values are known.
import type { Config } from '../check/config.js'
import { CliError, EXIT, usageError } from '../shared/errors.js'
import { type Binding, bindingsIn, withBinding } from './bindings.js'
import { type Recipe, valueArgs, withValues } from './recipes.js'

export const APPLY =
  'wl config apply <recipe> [--value <name>=<text>]... [--user | --shared] [--json]'
export const DETECT = 'wl config detect [--json]'

/** Keeps the bindings that exist, including an explicit none. Changing one is for config bind. */
export function withRecipe(
  config: Config | null,
  existing: readonly Binding[],
  name: string,
  recipe: { bindings: Binding[] },
) {
  const occupied = new Map(existing.map((binding) => [binding.point, binding]))
  const added: Binding[] = []
  const kept: Binding[] = []
  let next = config
  for (const binding of recipe.bindings) {
    const known = occupied.get(binding.point)
    if (known) kept.push(known)
    else {
      const chosen = /^run\./.test(binding.point) ? { ...binding, recipe: name } : binding
      next = withBinding(next, chosen)
      added.push(chosen)
    }
  }
  return { config: next, added, kept }
}

/** The bindings with what the person gave. A recipe without values takes none. */
export function filled(name: string, recipe: Recipe, given: readonly string[]): Binding[] {
  const values: Record<string, string> = { ...recipe.defaults }
  for (const entry of given) {
    const [key = '', ...text] = entry.split('=')
    if (!(key in recipe.values))
      throw usageError(
        Object.keys(recipe.values).length
          ? `${name} asks for ${Object.keys(recipe.values).join(', ')}, and not for ${key}.`
          : `${name} asks for no value.`,
        APPLY,
      )
    // Left empty, it stays as the recipe has it.
    values[key] = text.join('=').trim() || (recipe.defaults[key] ?? '')
  }
  if (Object.keys(recipe.values).some((key) => !values[key]))
    throw new CliError(
      `The recipe ${name} needs ${Object.entries(recipe.values)
        .filter(([key]) => !values[key])
        .map(([key, help]) => `${key}, ${help}`)
        .join('; ')}.`,
      EXIT.refused,
      `wl config apply ${name}${valueArgs(recipe)}`,
    )
  return recipe.bindings.flatMap((binding) => {
    const { point, source, change, ...rest } = binding
    const named = point.replace(/\{\{([a-z0-9-]+)\}\}/g, (_, key: string) => values[key] ?? '')
    try {
      return bindingsIn({
        bindings: {
          [named]: {
            ...rest,
            source: withValues(source, values),
            ...(change === undefined ? {} : { change: withValues(change, values) }),
          },
        },
      })
    } catch (error) {
      throw usageError((error as Error).message, APPLY)
    }
  })
}
