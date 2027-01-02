// The recipes that wl doctor can name: the ones that would work here and the ones that are broken.
import type { AdapterContext, ClientAdapter } from '../install/adapter.js'
import { type Binding, resolveBindings } from '../integrations/bindings.js'
import {
  detectRecipes,
  recipeCatalog,
  recipeSourceLine,
  recipesInUse,
} from '../integrations/recipes.js'
import type { Checked } from './lines.js'

/** The recipes that this checkout can use, and the ones that wl proposes for it. */
export function readRecipes(ctx: AdapterContext, store: string, selected: ClientAdapter | null) {
  let proposals: ReturnType<typeof detectRecipes>['proposals'] = []
  let catalog = recipeCatalog(ctx.root, store).sources
  if (ctx.root) {
    try {
      const detected = detectRecipes(
        ctx,
        resolveBindings(ctx.root, store),
        selected ? [selected] : undefined,
      )
      proposals = detected.proposals
      catalog = detected.recipeCatalog
    } catch {
      // Recipe suggestions remain optional when config needs repair.
    }
  }
  return { proposals, catalog }
}

export type Catalog = ReturnType<typeof recipeCatalog>['sources']

/** The recipes that are broken, and those in use that lack something. */
export function recipeFindings(
  catalog: Catalog,
  checkout: string | null,
  store: string,
): Checked[] {
  const findings: Checked[] = []
  for (const recipe of catalog.filter((entry) => !entry.valid))
    findings.push({
      name: `recipe ${recipe.name}`,
      ok: false,
      detail: recipeSourceLine(recipe),
      next: `correct ${recipe.file ?? 'the recipe'}, or remove it`,
    })
  // A recipe that nobody uses here can lack its key. One that is bound would fail when it is needed.
  let used = new Set<string>()
  try {
    if (checkout) {
      const same = recipesInUse(checkout, store)
      used = new Set(same.map(({ recipe }) => recipe))
      findings.push(...olderRecipes(resolveBindings(checkout, store), same))
    }
  } catch {
    // Settings that cannot be read have a finding of their own.
  }
  for (const { name, missing } of catalog)
    if (missing && used.has(name))
      findings.push({
        name: `recipe ${name}`,
        ok: false,
        detail: `${missing.join(', ')} ${missing.length === 1 ? 'is' : 'are'} missing in this environment`,
        next: 'set what is missing where wl runs, and never in a file of the repository',
      })
  return findings
}

/**
 * A binding keeps the text that its recipe had when it was applied, so an update of wl does not change what
 * runs here. The person is told, because the new text can close what the earlier one left open.
 */
function olderRecipes(
  bindings: readonly Binding[],
  same: readonly { recipe: string; binding: Binding }[],
): Checked[] {
  return bindings.flatMap(({ point, recipe }) =>
    recipe && !same.some((one) => one.binding.point === point && one.recipe === recipe)
      ? [
          {
            name: `recipe ${recipe}`,
            ok: true,
            detail: `${point} has another text than the one of this version. Somebody edited it, or it is from an earlier one`,
            next: `to take the new one, run wl config bind ${point} none, remove that binding from the file it names and run wl config apply ${recipe}`,
            offer: true as const,
          },
        ]
      : [],
  )
}
