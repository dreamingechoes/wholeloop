// The files that the bundle has inside, so that the installed wl needs none beside it.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { readConventions } from './conventions.mjs'
import { readPage, readProof } from './page.mjs'
import { readRecipes } from './recipes.mjs'
import { readGuides, readSkills } from './skills.mjs'
import { readStandIns } from './stand-ins.mjs'
import { readStates } from './states.mjs'

export function definitions(root) {
  const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  const values = {
    __WL_VERSION__: version,
    __WL_RECIPES__: readRecipes(root),
    __WL_CONVENTIONS__: readConventions(root),
    __WL_GUIDES__: readGuides(root),
    __WL_PAGE__: readPage(root),
    __WL_PROOF__: readProof(root),
    __WL_SKILLS__: readSkills(root),
    __WL_STAND_INS__: readStandIns(root),
    __WL_STATES__: readStates(root),
  }
  return Object.fromEntries(
    Object.entries(values).map(([name, value]) => [name, JSON.stringify(value)]),
  )
}
