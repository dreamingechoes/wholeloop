// A local pull request record lets the fixture exercise wl pr and wl release without GitHub.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'

const args = process.argv.slice(2)
const flags = (name) => args[args.indexOf(name) + 1]
const [command, subcommand] = args
const file = process.env.WL_SMOKE_PR
const request = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null

if (command === 'auth') process.exit(0)
if (command === 'api') {
  // The fixture is a module with no deployment. Its Success and learn checks still run.
  console.log(JSON.stringify({ statuses: [], check_runs: [] }))
  process.exit(0)
}
if (command === 'pr') {
  if (subcommand === 'list') console.log(JSON.stringify(request?.state === 'OPEN' ? [request] : []))
  else if (subcommand === 'view' && request) console.log(JSON.stringify(request))
  else if (subcommand === 'create' || (subcommand === 'edit' && request)) {
    const updated = {
      ...request,
      ...(subcommand === 'create'
        ? {
            state: 'OPEN',
            number: (request?.number ?? 0) + 1,
            url: `https://github.com/example/fixture/pull/${(request?.number ?? 0) + 1}`,
            head: flags('--head'),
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
