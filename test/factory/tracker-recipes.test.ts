// The factory with the trackers of other services (#629): a task goes from their board to its draft, and
// the card follows it until a person moves it. A stand-in keeps the state of the cards.
import { expect, it } from 'vitest'
import { QUEUE } from '../../measure/smoke/factory.js'
import {
  type Answer,
  type Asked,
  runRecipe,
  SECRET,
  standIn,
  towards,
} from '../check/service-recipes.js'
import { tempDir } from '../helpers/temp.js'
import { fixture, isolatePath } from './fixture.js'

const [TASK] = QUEUE
interface Board {
  /** The state of each card, by its id. */
  cards: Record<string, string>
  comments: string[]
}
const STATES = ['Ready', 'In Progress', 'In Review']

function linear(board: Board) {
  return ({ body }: Asked): Answer => {
    const { query, variables } = body as {
      query: string
      variables: { id: string; input: Record<string, string> }
    }
    const { id, input } = variables
    if (query.includes('commentCreate')) {
      board.comments.push(`${input.issueId}: ${input.body}`)
      return { json: { data: { commentCreate: { success: true } } } }
    }
    if (query.includes('issueUpdate')) {
      board.cards[id] = (input.stateId ?? '').replace('state of ', '')
      return { json: { data: { issueUpdate: { success: true } } } }
    }
    if (query.includes('issue(id'))
      return {
        json: {
          data: {
            issue: {
              state: { name: board.cards[id] },
              team: { states: { nodes: STATES.map((name) => ({ id: `state of ${name}`, name })) } },
            },
          },
        },
      }
    const nodes = Object.entries(board.cards).flatMap(([identifier, state], index) =>
      state === 'Ready'
        ? [
            {
              ...{ identifier, title: TASK?.title, description: TASK?.body, priority: 0 },
              ...{ url: `https://linear.app/example/issue/${identifier}`, sortOrder: index },
              ...{ createdAt: '2027-01-04T08:00:00Z', assignee: null, labels: { nodes: [] } },
              creator: { email: 'ada@example.com' },
              inverseRelations: {
                nodes: index
                  ? []
                  : [
                      {
                        type: 'blocks',
                        issue: { identifier: 'ENG-9', state: { type: 'started' } },
                      },
                    ],
              },
            },
          ]
        : [],
    )
    return {
      json: {
        data: {
          teams: { nodes: [{ states: { nodes: [{ id: 'state of Ready' }] } }] },
          issues: { pageInfo: { hasNextPage: false, endCursor: null }, nodes },
        },
      },
    }
  }
}

function jira(board: Board) {
  return ({ body, url, method }: Asked): Answer => {
    const [, id = '', rest] = /\/issue\/([^/]+)(?:\/(\w+))?$/.exec(url.pathname) ?? []
    if (url.pathname.endsWith('/myself')) return { json: { accountId: 'ada' } }
    if (rest === 'comment') {
      board.comments.push(`${id}: ${(body as { body: string }).body}`)
      return { status: 201, json: {} }
    }
    if (rest === 'transitions' && method === 'POST') {
      const { transition } = body as { transition: { id: string } }
      board.cards[id] = STATES[Number(transition.id)] ?? ''
      return { status: 204, json: '' }
    }
    if (rest === 'transitions')
      return {
        json: { transitions: STATES.map((name, index) => ({ id: `${index}`, to: { name } })) },
      }
    if (id) return { json: { fields: { status: { name: board.cards[id] } } } }
    const issues = Object.entries(board.cards).flatMap(([key, state], index) =>
      state === 'Ready'
        ? [
            {
              key,
              fields: {
                ...{
                  summary: TASK?.title,
                  description: TASK?.body,
                  priority: null,
                  assignee: null,
                  creator: { emailAddress: 'ada@example.com' },
                },
                ...{ issuetype: { name: 'Task' }, created: '2027-01-04T08:00:00.000+0000' },
                issuelinks: index
                  ? []
                  : [
                      {
                        type: { inward: 'is blocked by' },
                        inwardIssue: {
                          key: 'ENG-9',
                          fields: { status: { statusCategory: { key: 'new' } } },
                        },
                      },
                    ],
              },
            },
          ]
        : [],
    )
    return { json: { isLast: true, issues } }
  }
}

const TRACKERS = {
  'linear-issues': {
    ...{ answer: linear, values: { team: 'ENG', state: 'Ready', authors: 'ada@example.com' } },
    env: { LINEAR_API_KEY: SECRET },
  },
  'jira-issues': {
    ...{ answer: jira, values: { project: 'ENG', status: 'Ready', authors: 'ada@example.com' } },
    env: {
      ...{ JIRA_URL: 'https://example.atlassian.net', JIRA_EMAIL: 'ada@example.com' },
      JIRA_API_TOKEN: SECRET,
    },
  },
} as const

it.each(Object.entries(TRACKERS))('takes a task of %s to its draft', async (recipe, tracker) => {
  // The first one waits for another issue, and somebody has the third one already.
  const board: Board = {
    cards: { 'ENG-1': 'Ready', 'ENG-2': 'Ready', 'ENG-3': 'In Review' },
    comments: [],
  }
  const server = await standIn(tracker.answer(board))
  try {
    const f = fixture()
    isolatePath(f)
    Object.assign(f.env, tracker.env, towards(server.url), { HOME: tempDir() })
    const { code } = JSON.parse((await f.command(['setup', '--json'])).output)
    const values = Object.entries(tracker.values).map(
      ([name, value]) => `${recipe}.${name}=${value}`,
    )
    const applied = JSON.parse(
      await f.scripted(
        ...[
          'setup',
          '--apply',
          code,
          'work=alone',
          'alone.walls=none',
          'client=opencode',
          `tasks=${recipe}`,
        ],
        ...[...values, '--json'],
      ),
    )
    expect(applied.applied.readings).toEqual([{ recipe, what: 'tasks', found: 2 }])
    await f.scripted(
      ...['config', 'set', 'queue-states', 'taken=In Progress,review=In Review', '--user'],
    )
    // Writing on a board is a grant of its own, which working alone does not include.
    await f.scripted(
      ...[
        'policy',
        'grant',
        '--without-walls',
        '--points',
        'spec,result',
        '--review',
        'angles',
        '--runs',
        '2',
        '--hours',
        '1,2',
      ],
      ...['--paths', 'titles.js,titles.test.js', '--comment', '--move'],
    )
    const { code: ended, output } = await f.command(['factory', '--json'])
    expect(ended, output).toBe(0)
    expect(board.cards).toEqual({ 'ENG-1': 'Ready', 'ENG-2': 'In Review', 'ENG-3': 'In Review' })
    expect(board.comments.join('\n')).toMatch(/^ENG-2: .*pull/s)
    expect(output + board.comments.join('\n')).not.toContain(SECRET)

    // A person took it back, so wl leaves it where it is and says so.
    board.cards['ENG-2'] = 'Ready'
    const moved = await runRecipe(recipe, 'tasks.move', tracker, server.url, {
      ...{ WHOLELOOP_TASK_ID: 'ENG-2', WHOLELOOP_TASK_TO: 'Done' },
      WHOLELOOP_TASK_FROM: 'In Review',
    })
    expect(moved).toEqual({ code: 3, output: expect.stringContaining('it is in Ready') })
    expect(board.cards['ENG-2']).toBe('Ready')
  } finally {
    server.close()
  }
})
