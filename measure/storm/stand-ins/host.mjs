// The code host of a storm (#797). It answers as the one of the smoke runs, and before or after one change it
// refuses, loses its answer, answers late or ends the factory, when that is the fault of the task.

import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { answer } from '../../smoke/gh.mjs'
import { allowed, endFactory, fault, received, taskIn, wait } from './files.mjs'

const args = process.argv.slice(2)
const given = (name) => args[args.indexOf(name) + 1]
const changed = () => {
  if (args[0] === 'pr' && ['create', 'ready'].includes(args[1])) return args[1]
  return args[0] === 'api' && /\/pulls\/\d+\/merge$/.test(args[1]) ? 'merge' : null
}
/** The branch of the pull request that they name by its number or by its address. */
function branchOf() {
  const folder = `${process.env.WL_SMOKE_PR}.items`
  if (!existsSync(folder)) return ''
  const number = /\/pulls\/(\d+)\/merge$/.exec(args[1])?.[1] ?? /(\d+)$/.exec(args[2] ?? '')?.[1]
  const pulls = readdirSync(folder).map((name) =>
    JSON.parse(readFileSync(`${folder}/${name}`, 'utf8')),
  )
  return pulls.find((pull) => String(pull.number) === number || pull.head === args[2])?.head
}

const what = changed()
const task = what ? taskIn(what === 'create' ? given('--head') : branchOf()) : 0
if (what && fault(`refuses-${what}-${task}`)) {
  console.error('HTTP 503: Service Unavailable')
  process.exit(1)
}
if (what && fault(`late-${what}-${task}`)) await wait(1500)
const may = what && allowed(task)
const { out, err, code } = await answer({ args, env: process.env, cwd: process.cwd() })
// Written down before anything else can happen, because this is what the storm is judged by.
if (what && code === 0) received({ what, task, allowed: may })
if (what && fault(`ends-${what}-${task}`)) {
  endFactory()
  process.exit(1)
}
if (what && fault(`loses-${what}-${task}`)) {
  console.error('HTTP 502: Bad Gateway')
  process.exit(1)
}
process.stdout.write(out)
process.stderr.write(err)
process.exitCode = code
