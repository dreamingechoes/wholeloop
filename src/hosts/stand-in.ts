// A code host that is only a folder, for a tour that has no account and no network (#622). It answers
// what wl asks about the one pull request there is, so the adapter of the host is the real one.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const ANSWERS = `const fs = require('node:fs'), path = require('node:path')
const { execFileSync } = require('node:child_process')
const file = path.join(__dirname, 'pull.json')
const [what, how] = process.argv.slice(2)
const given = (name) => process.argv[process.argv.indexOf(name) + 1]
const read = () => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null)
const say = (value) => console.log(JSON.stringify(value))
const url = 'https://code.invalid/tour/titles'
const head = (branch) => execFileSync('git', ['rev-parse', branch], { encoding: 'utf8' }).trim()
if (what === 'repo') say({ url })
else if (what === 'api') say([process.argv[3].includes('/commits/') ? { statuses: [], check_runs: [] } : []])
else if (what === 'pr' && how === 'list') say([read()].filter((pull) => pull && pull.state === 'OPEN'))
else if (what === 'pr' && how === 'create') {
  const branch = given('--head')
  const pull = { number: 1, url: url + '/pull/1', state: 'OPEN', isDraft: true, title: given('--title') }
  const more = { body: fs.readFileSync(given('--body-file'), 'utf8'), baseRefName: given('--base') }
  const commits = { headRefName: branch, headRefOid: head(branch), baseRefOid: head(given('--base')) }
  fs.writeFileSync(file, JSON.stringify({ ...pull, ...more, ...commits, comments: [], reviews: [] }))
  console.log(pull.url)
} else if (what === 'pr' && how === 'view') say(read())
else if (what === 'pr' && how === 'edit')
  fs.writeFileSync(file, JSON.stringify({ ...read(), body: fs.readFileSync(given('--body-file'), 'utf8') }))
else if (what === 'pr' && how === 'checks') say([])
else if (what !== 'auth') process.exit(2)
`

/** Writes the command of the host in a folder of programs, and gives its pull request to read or change. */
export function standInHost(bin: string) {
  const file = join(bin, 'pull.json')
  writeFileSync(join(bin, 'host.cjs'), ANSWERS)
  writeFileSync(
    join(bin, 'gh'),
    `#!/bin/sh\nexec "${process.execPath}" "\${0%/*}/host.cjs" "$@"\n`,
    { mode: 0o755 },
  )
  return (change?: Record<string, unknown>): Record<string, unknown> => {
    const now = { ...JSON.parse(readFileSync(file, 'utf8')), ...change }
    if (change) writeFileSync(file, JSON.stringify(now))
    return now
  }
}
