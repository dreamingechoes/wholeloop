// Embed the conventions next to the recipes, for the same reason: a bundled CLI works outside its checkout.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

export function readConventions(root) {
  const dir = join(root, 'conventions')
  const file = (name) => join(dir, name, 'convention.json')
  return Object.fromEntries(
    readdirSync(dir)
      .filter((name) => existsSync(file(name)))
      .sort()
      .map((name) => [name, JSON.parse(readFileSync(file(name), 'utf8'))]),
  )
}
