// A local pull request record lets the fixture exercise wl pr and wl release without GitHub.

import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'

const args = process.argv.slice(2)
const flags = (name) => args[args.indexOf(name) + 1]
const [command, subcommand] = args
const file = process.env.WL_SMOKE_PR
const request = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null

if (command === 'auth') process.exit(0)
if (command === 'api') {
  const preview = process.env.WL_SMOKE_PREVIEW
  const endpoint = args[1] || ''
  const response =
    preview && endpoint.endsWith('/deployments/1/statuses')
      ? [{ id: 1, state: 'success', environment_url: preview }]
      : preview && endpoint.endsWith(`/deployments?sha=${request?.headRefOid}`)
        ? [{ id: 1, environment: 'preview' }]
        : endpoint.includes('/deployments')
          ? []
          : { statuses: [], check_runs: [] }
  console.log(JSON.stringify([response]))
  process.exit(0)
}
if (command === 'pr') {
  if (subcommand === 'list') console.log(JSON.stringify(request?.state === 'OPEN' ? [request] : []))
  else if (subcommand === 'view' && request) console.log(JSON.stringify(request))
  else if (subcommand === 'comment' && request) process.exit(0)
  else if (subcommand === 'create' || (subcommand === 'edit' && request)) {
    const updated = {
      ...request,
      ...(subcommand === 'create'
        ? {
            state: 'OPEN',
            number: (request?.number ?? 0) + 1,
            url: `https://github.com/example/fixture/pull/${(request?.number ?? 0) + 1}`,
            head: flags('--head'),
            headRefOid: execFileSync('git', ['rev-parse', '--verify', flags('--head')], {
              encoding: 'utf8',
            }).trim(),
            title: flags('--title'),
            isDraft: args.includes('--draft'),
          }
        : {}),
      body: readFileSync(flags('--body-file'), 'utf8'),
    }
    writeFileSync(file, JSON.stringify(updated))
    console.log(updated.url)
  } else process.exit(2)
} else process.exit(2)
