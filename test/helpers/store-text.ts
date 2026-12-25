// Everything that a store holds, to prove that something was never written there.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

export const storeText = (folder: string): string =>
  readdirSync(folder, { recursive: true, encoding: 'utf8' })
    .map((name) => join(folder, name))
    .filter((path) => statSync(path).isFile())
    .map((path) => readFileSync(path, 'utf8'))
    .join('\n')
