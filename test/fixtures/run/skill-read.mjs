#!/usr/bin/env node
// A native fixture enforces the client's directory rules before opening each installed guide.
import { readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { basename, dirname } from 'node:path'

const client = basename(process.argv[1])
const args = process.argv.slice(2)
const glob = (pattern, value) => {
  const expression = pattern
    .split('*')
    .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*')
  return new RegExp(`^${expression}$`).test(value)
}
function permitted(path) {
  if (client === 'codex') return args[args.indexOf('--sandbox') + 1] === 'workspace-write'
  if (client === 'claude') {
    const rules = args[args.indexOf('--allowedTools') + 1].split(',')
    return rules.some((rule) => rule.startsWith('Read(//') && glob(rule.slice(6, -1), path))
  }
  const { permissions } = JSON.parse(process.env.OPENCODE_CONFIG_CONTENT)
  const allowed = (action, resource) =>
    permissions.findLast((rule) => glob(rule.action, action) && glob(rule.resource, resource))
      ?.effect === 'allow'
  return allowed('external_directory', `${dirname(path)}/*`) && allowed('read', path)
}
const guides = JSON.parse(process.env.WL_TEST_GUIDES).map((path) => realpathSync(path))
for (const path of guides) {
  if (!permitted(path)) throw new Error(`Permission refused: ${path}`)
  if (!readFileSync(path, 'utf8').includes('checked by test'))
    throw new Error(`Wrong guide: ${path}`)
}
writeFileSync(process.env.WL_TEST_READS, JSON.stringify(guides))
const session = 'fixture-skill-read'
console.log(
  JSON.stringify(
    client === 'claude'
      ? { type: 'result', session_id: session }
      : client === 'codex'
        ? { type: 'thread.started', thread_id: session }
        : { type: 'step_finish', sessionID: session },
  ),
)
