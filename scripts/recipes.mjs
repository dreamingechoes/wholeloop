// Embed recipes alongside skills so a bundled CLI also works outside its checkout (#309).
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

export function readRecipes(root) {
  const dir = join(root, 'recipes')
  return Object.fromEntries(
    readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && existsSync(join(dir, entry.name, 'recipe.json')))
      .map(({ name }) => [name, JSON.parse(readFileSync(join(dir, name, 'recipe.json'), 'utf8'))]),
  )
}
