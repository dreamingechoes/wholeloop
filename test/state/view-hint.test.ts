// A hint that comes back is noise, and one for a person with a single project is of no use.
import { beforeAll, expect, it } from 'vitest'
import { skillInvoker } from '../../src/agent/skill.js'
import { HEADLESS } from '../../src/shared/headless.js'
import { appendEvent, registerRepo, writeViewFile } from '../../src/state/store.js'
import { viewHint } from '../../src/status/view-hint.js'
import { tempDir, tempRepo } from '../helpers/temp.js'
import { recorded } from '../log/log-fixture.js'
import { planned } from '../view/view-fixture.js'

let f: ReturnType<typeof recorded>
let other: string
beforeAll(() => {
  f = recorded()
  other = tempRepo()
})

const LINE = 'See the work of your 2 projects in one page:'
/** Work in this many projects, each of them registered as wl does. */
function work(projects: number) {
  const store = tempDir()
  for (const [index, repo] of [f.repo, other].slice(0, projects).entries()) {
    registerRepo(store, repo, null)
    appendEvent(store, `names-${index}`, repo, planned)
  }
  return store
}
const hint = (store: string, env: NodeJS.ProcessEnv = {}) =>
  viewHint(store, env, skillInvoker({ HOME: store, ...env }, null))

it.each<[string, number, NodeJS.ProcessEnv, (store: string) => void, string | null]>([
  ['two projects', 2, {}, () => {}, `${LINE} wl view`],
  ['a session of a client', 2, { CLAUDE_CODE_SESSION_ID: 's' }, () => {}, `${LINE} /wl-view`],
  ['one project', 1, {}, () => {}, null],
  ['a second project without work', 1, {}, (store) => registerRepo(store, other, null), null],
  ['a page that was opened', 2, {}, (store) => writeViewFile(store, 'index.html', ''), null],
  ['a turn without a person', 2, { [HEADLESS]: 'run' }, () => {}, null],
])('is for %s: %#', (_, projects, env, before, expected) => {
  const store = work(projects)
  before(store)
  expect(hint(store, env)).toBe(expected)
  expect(hint(store, env)).toBeNull()
})

it.each([['next'], ['status', '--all']])('comes once with wl %s', async (...args) => {
  const extra = { WHOLELOOP_HOME: work(2) }
  const json = await f.wl([...args, '--json'], { extra })
  expect(json.out).not.toContain(LINE)
  expect((await f.wl(args, { extra })).out).toContain(`${LINE} wl view`)
  expect((await f.wl(args, { extra })).out).not.toContain(LINE)
})
