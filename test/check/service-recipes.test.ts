// Every recipe that reads from a service goes through the same cases (#629). A new one has to be here or
// among the local ones, with the reason, so nobody learns from the factory what its author did not try.
import { readdirSync, readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { recipeSchema } from '../../src/contracts/integrations.js'
import { matches } from '../../src/contracts/validate.js'
import {
  type Answer,
  type Asked,
  type Mode,
  recipeNamed,
  runRecipe,
  SECRET,
  type Service,
  standIn,
} from './service-recipes.js'

const linearIssue = (number: number, extra: object = {}) => ({
  ...{ identifier: `ENG-${number}`, title: `Task ${number}`, description: null, priority: 0 },
  ...{ url: `https://linear.app/example/issue/ENG-${number}`, sortOrder: number },
  ...{ createdAt: '2027-01-04T08:00:00.000Z', assignee: null, labels: { nodes: [] } },
  ...{ inverseRelations: { nodes: [] }, ...extra },
})
const blocks = (identifier: string, type: string, kind = 'blocks') => ({
  type: kind,
  issue: { identifier, state: { type } },
})
function linear({ body, headers, url }: Asked): Answer {
  const { variables } = body as { variables: Record<string, string | null> }
  const right = url.href === 'https://api.linear.app/graphql' && headers.authorization === SECRET
  if (!right || variables.team !== 'ENG' || variables.state !== 'Ready')
    return { json: { errors: [{ message: SECRET }] } }
  const first = variables.after === null
  return {
    json: {
      data: {
        teams: { nodes: [{ states: { nodes: [{ id: 'state-1' }] } }] },
        issues: {
          pageInfo: { hasNextPage: first, endCursor: first ? 'next' : null },
          nodes: first
            ? [
                linearIssue(2, {
                  inverseRelations: {
                    nodes: [
                      blocks('ENG-1', 'started'),
                      blocks('ENG-9', 'completed'),
                      blocks('ENG-8', 'started', 'related'),
                    ],
                  },
                }),
              ]
            : [
                linearIssue(1, {
                  description: 'Its text',
                  priority: 1,
                  assignee: { name: 'Ada' },
                  labels: { nodes: [{ name: 'Bug' }] },
                }),
              ],
        },
      },
    },
  }
}

const jiraIssue = (number: number, extra: object = {}) => ({
  key: `ABC-${number}`,
  fields: {
    ...{ summary: `Task ${number}`, description: null, created: '2027-01-04T09:00:00.000+0100' },
    ...{ priority: null, issuetype: { name: 'Task' }, assignee: null, issuelinks: [], ...extra },
  },
})
const link = (key: string, category: string, inward = 'is blocked by') => ({
  type: { inward, outward: 'blocks' },
  inwardIssue: { key, fields: { status: { statusCategory: { key: category } } } },
})
function jira({ body, headers, url, method }: Asked): Answer {
  const signed = `Basic ${Buffer.from(`ada@example.com:${SECRET}`).toString('base64')}`
  if (headers.authorization !== signed) return { status: 401, json: { message: SECRET } }
  if (url.pathname === '/rest/api/2/myself') return { json: { accountId: 'ada' } }
  const { jql, nextPageToken } = body as Record<string, string>
  if (
    method !== 'POST' ||
    url.pathname !== '/rest/api/2/search/jql' ||
    jql !== 'project = "ABC" AND status = "Ready \\"now\\"" ORDER BY Rank ASC'
  )
    return { status: 400, json: { errorMessages: [SECRET] } }
  return nextPageToken
    ? {
        json: {
          isLast: true,
          issues: [
            jiraIssue(2, {
              issuelinks: [
                link('ABC-1', 'indeterminate'),
                link('ABC-9', 'done'),
                link('ABC-8', 'new', 'relates to'),
                {
                  type: { inward: 'is blocked by', outward: 'blocks' },
                  outwardIssue: { key: 'ABC-3' },
                },
              ],
            }),
          ],
        },
      }
    : {
        json: {
          isLast: false,
          nextPageToken: 'next',
          issues: [
            jiraIssue(1, {
              description: 'Its text',
              priority: { name: 'Highest' },
              issuetype: { name: 'Bug' },
              assignee: { displayName: 'Ada' },
            }),
          ],
        },
      }
}

const sentryIssue = (number: number, extra: object = {}) => ({
  ...{
    id: String(number),
    shortId: `WEB-${number}`,
    title: `Error ${number}`,
    count: `${number}0`,
  },
  ...{ userCount: number, firstSeen: '2027-01-04T08:00:00Z', lastSeen: '2027-01-05T08:00:00Z' },
  ...{ culprit: 'titles', metadata: {}, level: 'error', ...extra },
  permalink: `https://example.sentry.io/issues/${number}/`,
})
function sentry({ headers, url }: Asked): Answer {
  const { searchParams: asked, pathname, host } = url
  const cursor = asked.get('cursor')
  if (
    host !== 'sentry.io' ||
    pathname !== '/api/0/organizations/example/issues/' ||
    headers.authorization !== `Bearer ${SECRET}` ||
    asked.get('project') !== 'web' ||
    asked.get('query') !== '' ||
    asked.get('start') !== '2027-01-04T07:00:00' ||
    asked.get('end') !== '2027-01-06T07:00:00'
  )
    return { status: 403, json: { detail: SECRET } }
  const other = (rel: string, results: boolean, value: string) =>
    `<${url.href}&cursor=${value}>; rel="${rel}"; results="${results}"; cursor="${value}"`
  return {
    headers: {
      link: [other('previous', Boolean(cursor), '0:0:1'), other('next', !cursor, '0:100:0')].join(
        ', ',
      ),
    },
    json: cursor ? [sentryIssue(2)] : [sentryIssue(1, { metadata: { filename: 'src/titles.js' } })],
  }
}

const day = '2027-01-04T08:00:00.000Z'
const SERVICES: Record<string, Service> = {
  'linear-issues': {
    point: 'tasks.queue',
    values: { team: 'ENG', state: 'Ready' },
    env: { LINEAR_API_KEY: SECRET },
    answer: linear,
    pages: 2,
    prints: [
      {
        ...{ id: 'ENG-1', title: 'Task 1', body: 'Its text', createdAt: day, position: 0 },
        ...{ url: 'https://linear.app/example/issue/ENG-1', priority: 1, type: 'fix' },
        ...{ assignees: ['Ada'], blockedBy: [] },
      },
      {
        ...{ id: 'ENG-2', title: 'Task 2', body: '', createdAt: day, position: 1 },
        ...{ url: 'https://linear.app/example/issue/ENG-2', assignees: [], blockedBy: ['ENG-1'] },
      },
    ],
  },
  'jira-issues': {
    point: 'tasks.queue',
    values: { project: 'ABC', status: 'Ready "now"' },
    env: {
      JIRA_URL: 'https://example.atlassian.net',
      JIRA_EMAIL: 'ada@example.com',
      JIRA_API_TOKEN: SECRET,
    },
    answer: jira,
    // The account is asked for first.
    pages: 3,
    prints: [
      {
        ...{ id: 'ABC-1', title: 'Task 1', body: 'Its text', createdAt: day, position: 0 },
        ...{ url: 'https://example.atlassian.net/browse/ABC-1', priority: 1, type: 'fix' },
        ...{ assignees: ['Ada'], blockedBy: [] },
      },
      {
        ...{ id: 'ABC-2', title: 'Task 2', body: '', createdAt: day, position: 1 },
        ...{
          url: 'https://example.atlassian.net/browse/ABC-2',
          assignees: [],
          blockedBy: ['ABC-1'],
        },
      },
    ],
  },
  'sentry-errors': {
    point: 'errors.read',
    env: { SENTRY_ORG: 'example', SENTRY_PROJECT: 'web', SENTRY_AUTH_TOKEN: SECRET },
    answer: sentry,
    pages: 2,
    prints: [
      [1, 'src/titles.js'],
      [2, 'titles'],
    ].map(([number, location]) => ({
      ...{ id: `WEB-${number}`, title: `Error ${number}`, count: `${number}0`, people: number },
      ...{ firstSeen: '2027-01-04T08:00:00Z', lastSeen: '2027-01-05T08:00:00Z', location },
      ...{ url: `https://example.sentry.io/issues/${number}/`, labels: ['error'] },
    })),
  },
  'posthog-signups': {
    point: 'metric.signups',
    env: { POSTHOG_HOST: '<service>', POSTHOG_PROJECT_ID: '7', POSTHOG_API_KEY: SECRET },
    answer: ({ headers }) =>
      headers.authorization === `Bearer ${SECRET}`
        ? { json: { results: [[12]] } }
        : { status: 401, json: SECRET },
    pages: 'One number answers the question.',
    prints: 12,
  },
  'http-page-weight': {
    point: 'metric.page-weight',
    env: { WHOLELOOP_PAGE_URL: '<service>/' },
    answer: () => ({ json: 'Five!' }),
    pages: 'It weighs one answer.',
    strange: 'Any page has a weight.',
    prints: '5 bytes',
  },
}

/** These read something of this machine, or GitHub through gh, which keeps the sign-in and the pages. */
const LOCAL: Record<string, string> = {
  'agent-docker': 'It runs a container.',
  'container-docker': 'It runs a container.',
  'flipper-exposure': 'It asks the application of the repository.',
  'github-column': 'gh asks. Its own cases are in queue-recipes.test.ts.',
  'github-issues': 'gh asks. Its own cases are in queue-recipes.test.ts.',
  'github-milestone': 'gh asks. Its own cases are in queue-recipes.test.ts.',
  'markdown-list': 'It reads a file.',
  'notify-linux': 'It shows a message.',
  'notify-macos': 'It shows a message.',
  'npm-updates': 'npm asks.',
}
const PERIOD = {
  WHOLELOOP_ERRORS_FROM: '2027-01-04T07:00:00.000Z',
  WHOLELOOP_ERRORS_TO: '2027-01-06T07:00:00.000Z',
}

/** The one that the guide writes for an invented tracker has the same cases as the shipped ones. */
const guide = readFileSync('docs/extending.md', 'utf8')
const [, written = ''] = /<!-- example: recipe -->\s*```json\n(.*?)\n```/s.exec(guide) ?? []
const EXAMPLE = 'the example of the guide'
SERVICES[EXAMPLE] = {
  recipe: JSON.parse(written),
  point: 'tasks.queue',
  values: { list: 'Ready' },
  env: { TRACKER_TOKEN: SECRET },
  answer: ({ url, headers }) => {
    if (url.host !== 'tracker.example' || headers.authorization !== `Bearer ${SECRET}`)
      return { status: 401, json: SECRET }
    const page = Number(url.searchParams.get('page'))
    const card = { key: `T-${page}`, name: `Task ${page}`, text: 'Its text', waitsFor: [] }
    return { json: { cards: [card], nextPage: page === 1 ? 2 : null } }
  },
  pages: 2,
  prints: [1, 2].map((number, position) => ({
    ...{ id: `T-${number}`, title: `Task ${number}`, body: 'Its text', blockedBy: [], position },
  })),
}

async function reading(name: string, mode: Mode = 'good', extra: NodeJS.ProcessEnv = {}) {
  const service = SERVICES[name] as Service
  const server = await standIn(service.answer, mode)
  try {
    const read = await runRecipe(service.recipe ?? name, service.point, service, server.url, {
      ...PERIOD,
      ...extra,
    })
    return { ...read, asked: server.asked }
  } finally {
    server.close()
  }
}
const definition = (name: string) => SERVICES[name]?.recipe ?? recipeNamed(name)
const printed = (output: string) => {
  try {
    return JSON.parse(output)
  } catch {
    return output.trim()
  }
}

it('has a case for every recipe, or the reason why it needs none', () => {
  const shipped = Object.keys(SERVICES).filter((name) => name !== EXAMPLE)
  expect([...shipped, ...Object.keys(LOCAL)].sort()).toEqual(readdirSync('recipes').sort())
  for (const name of Object.keys(LOCAL))
    expect(JSON.stringify(recipeNamed(name).bindings), name).not.toMatch(/fetch\(|curl /)
})

it.each(Object.entries(SERVICES))('%s names each variable that it needs', (name, { env }) => {
  expect(matches(recipeSchema, definition(name))).toBe(true)
  expect(Object.keys(env).sort()).toEqual(Object.keys(definition(name).variables).sort())
})

it.each(Object.entries(SERVICES))('%s reads all of it', async (name, { pages, prints }) => {
  const { code, output, asked } = await reading(name)
  expect(code, output).toBe(0)
  expect(printed(output)).toEqual(prints)
  if (typeof pages === 'number') expect(asked).toHaveLength(pages)
  expect(output).not.toContain(SECRET)
})

const BROKEN = Object.entries(SERVICES).flatMap(([name, { env, strange }]) => [
  ...Object.keys(env).map((key) => [name, `${key} is missing`, 'good' as const, { [key]: '' }]),
  [name, 'the service refuses the key', 'refused' as const, {}],
  [name, 'the request fails', 'failed' as const, {}],
  ...(strange ? [] : [[name, 'the answer is something else', 'strange' as const, {}]]),
]) as [string, string, Mode, Record<string, string>][]
it.each(BROKEN)('%s fails when %s, and says nothing of the answer', async (name, _, mode, env) => {
  const { code, output } = await reading(name, mode, env)
  expect(code, output).not.toBe(0)
  // An empty list would say that there is nothing to do.
  expect(output.trim()).not.toBe('[]')
  expect(output).not.toContain(SECRET)
})
