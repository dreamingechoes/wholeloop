// The code host of a storm (#797). It answers as the one of the smoke runs, and before or after one change it
// refuses, loses its answer, answers late or ends the factory, when that is the fault of the task. The power can
// also go at one of these moments (#798), and then it waits for the end of everything.

import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { answer } from '../../smoke/gh.mjs'
import { allowed, endFactory, fault, received, taskIn, wait, write } from './files.mjs'

const args = process.argv.slice(2)
const given = (name) => args[args.indexOf(name) + 1]
const changed = () => {
  if (args[0] === 'pr' && ['create', 'ready'].includes(args[1])) return args[1]
  return args[0] === 'api' && /\/pulls\/\d+\/merge$/.test(args[1]) ? 'merge' : null
}
/** The pull request that they name by its number, by its address or by its branch. */
function pullOf() {
  const folder = `${process.env.WL_SMOKE_PR}.items`
  if (!existsSync(folder)) return undefined
  const number = /\/pulls\/(\d+)(?:\/\w+)?$/.exec(args[1])?.[1] ?? /(\d+)$/.exec(args[2] ?? '')?.[1]
  const names = [args[2], args.includes('--head') ? given('--head') : undefined]
  const pulls = readdirSync(folder).map((name) =>
    JSON.parse(readFileSync(`${folder}/${name}`, 'utf8')),
  )
  return pulls.find((pull) => String(pull.number) === number || names.includes(pull.head))
}
const branchOf = () => pullOf()?.head
/** The change that comes next when somebody only looks at a pull request or at its branch. */
function looked() {
  const pull = pullOf()
  const branch = pull?.head ?? (args.includes('--head') ? given('--head') : '')
  return `${!pull ? 'create' : pull.isDraft ? 'ready' : 'merge'}-${taskIn(branch)}`
}
/** The power goes now, and the one who cuts it ends this process too. */
async function cut(moment, which) {
  if (!fault(`cut-${moment}-${which}`)) return
  write('cut-now', moment)
  await wait(600_000)
}

const what = changed()
const task = what ? taskIn(what === 'create' ? given('--head') : branchOf()) : 0
if (what && fault(`refuses-${what}-${task}`)) {
  console.error('HTTP 503: Service Unavailable')
  process.exit(1)
}
if (what && fault(`late-${what}-${task}`)) await wait(1500)
await cut(what ? 'asked' : 'before', what ? `${what}-${task}` : looked())
const may = what && allowed(task)
const { out, err, code } = await answer({ args, env: process.env, cwd: process.cwd() })
// Written down before anything else can happen, because this is what the storm is judged by.
if (what && code === 0) received({ what, task, allowed: may })
if (what && fault(`ends-${what}-${task}`)) {
  endFactory()
  process.exit(1)
}
if (what) await cut('done', `${what}-${task}`)
if (what && fault(`loses-${what}-${task}`)) {
  console.error('HTTP 502: Bad Gateway')
  process.exit(1)
}
process.stdout.write(out)
process.stderr.write(err)
process.exitCode = code
