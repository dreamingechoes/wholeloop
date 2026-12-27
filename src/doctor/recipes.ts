// The recipes that wl doctor can name: the ones that would work here and the ones that are broken.
import type { AdapterContext, ClientAdapter } from '../install/adapter.js'
import { resolveBindings } from '../integrations/bindings.js'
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
    if (checkout) used = new Set(recipesInUse(checkout, store).map(({ recipe }) => recipe))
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
