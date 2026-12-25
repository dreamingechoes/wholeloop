#!/usr/bin/env node
// Milestones and issues of one disposable project, as gh or as glab, whichever its name starts with.
// A file named fail holds before or after: the next creation fails without the item, or with it.
import {
  appendFileSync,
  copyFileSync,
  existsSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { basename, dirname, join } from 'node:path'

const folder = dirname(process.argv[1])
const github = basename(process.argv[1]).startsWith('gh')
const web = github
  ? 'https://github.com/example/fixture'
  : 'https://gitlab.invalid/group/subgroup/fixture/-'
const args = process.argv.slice(2)
const input = args.includes('--input') ? JSON.parse(readFileSync(0, 'utf8')) : null
const file = (name) => join(folder, name)
const load = () =>
  existsSync(file('project.json'))
    ? JSON.parse(readFileSync(file('project.json'), 'utf8'))
    : { milestones: [], issues: [] }
const print = (value) => console.log(JSON.stringify(value))
const end = (message) => {
  console.error(message)
  process.exit(1)
}
appendFileSync(file('calls'), `${JSON.stringify({ args, input })}\n`)

if (args[0] === 'auth') process.exit(process.env.PLAN_HOST_AUTH === 'fail' ? 1 : 0)
if (args[0] === 'repo') {
  print({ url: web, visibility: process.env.PLAN_HOST_VISIBILITY ?? 'PRIVATE' })
  process.exit(0)
}
if (args[0] === 'pr' && args[1] === 'list') {
  console.log('[]')
  process.exit(0)
}
if (args[0] === 'pr' && args[1] === 'create') {
  copyFileSync(args[args.indexOf('--body-file') + 1], file('body.md'))
  console.log(`${web}/pull/7`)
  process.exit(0)
}
if (args[0] === 'issue' && args[1] === 'view') {
  const issue = load().issues.find(({ number }) => number === Number(args[2]))
  print({ ...issue, labels: [] })
  process.exit(0)
}
if (args[1] === 'graphql') {
  const number = Number(args.find((arg) => arg.startsWith('number='))?.slice('number='.length))
  const nodes = (items) =>
    items.map(({ body, ...item }) => ({ ...item, [number ? 'body' : 'description']: body }))
  const page = (list) => ({ nodes: list, pageInfo: { hasNextPage: false, endCursor: null } })
  const { milestones, issues } = load()
  if (args.some((arg) => arg.startsWith('since='))) {
    print([{ data: { repository: { issues: page(issues) } } }])
    process.exit(0)
  }
  const repository = number
    ? { milestone: { issues: page(nodes(issues.filter(({ milestone }) => milestone === number))) } }
    : { milestones: page(nodes(milestones)) }
  // A second page shows that every page is read.
  const empty = number ? { milestone: { issues: page([]) } } : { milestones: page([]) }
  print([{ data: { repository: empty } }, { data: { repository } }])
  process.exit(0)
}
const root = github ? 'repos/example/fixture' : 'projects/group%2Fsubgroup%2Ffixture'
if (args[0] !== 'api' || !args[1].startsWith(root)) process.exit(2)
const [path] = args[1].slice(root.length + 1).split('?')
if (!path) {
  print({
    web_url: web.replace(/\/-$/, ''),
    visibility: (process.env.PLAN_HOST_VISIBILITY ?? 'private').toLowerCase(),
  })
  process.exit(0)
}
const project = load()
const shown = (kind, item) =>
  github
    ? {
        number: item.number,
        title: item.title,
        [kind === 'milestones' ? 'description' : 'body']: item.body,
        html_url: item.url,
      }
    : {
        // The API of GitLab names a milestone by its id, and an issue by its number.
        id: kind === 'milestones' ? item.number : item.number + 9000,
        iid: kind === 'milestones' ? item.number + 9000 : item.number,
        title: item.title,
        description: item.body,
        web_url: item.url,
      }
const answer = (kind, items) => {
  // The REST lists of GitHub leave out new items for some seconds, so nothing may depend on them.
  if (github) end('HTTP 500: use GraphQL to list')
  for (const item of items) print(shown(kind, item))
}
const [kind, id, inside] = path.split('/')
const body = input && (input.body ?? input.description)
if (inside === 'issues' || (kind === 'issues' && !id && !input)) {
  const milestone = Number(id ?? /milestone=(\d+)/.exec(args[1])?.[1])
  const recent = args[1].includes('updated_after=')
  answer(
    'issues',
    project.issues.filter((issue) => recent || issue.milestone === milestone),
  )
} else if (!id && !input) answer(kind, project[kind])
else if (!id) {
  const fail = existsSync(file('fail')) ? readFileSync(file('fail'), 'utf8') : ''
  rmSync(file('fail'), { force: true })
  if (fail === 'before') end('HTTP 502: Bad Gateway')
  const number = (kind === 'milestones' ? 3 : 11) + project[kind].length
  const item = {
    number,
    title: input.title,
    body,
    url: `${web}/${kind}/${number}`,
    ...(kind === 'issues' ? { milestone: input.milestone ?? input.milestone_id } : {}),
  }
  project[kind].push(item)
  writeFileSync(file('project.json'), JSON.stringify(project))
  if (fail === 'after') end('HTTP 502: Bad Gateway')
  print(shown(kind, item))
} else {
  const item = project[kind].find(({ number }) => number === Number(id))
  if (!item) end(github ? 'gh: Not Found (HTTP 404)' : 'glab: 404 Not Found (HTTP 404)')
  if (input) {
    Object.assign(item, { title: input.title, body })
    writeFileSync(file('project.json'), JSON.stringify(project))
  }
  print(shown(kind, item))
}
