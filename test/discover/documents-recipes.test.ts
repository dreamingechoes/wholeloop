// A research that reads documents through a recipe (#630): what it finds can be cited, and a place that
// does not answer is one more unknown.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { type Answer, type Asked, SECRET, standIn, towards } from '../check/service-recipes.js'
import { isolatedClientEnv, memoryIo } from '../helpers/io.js'
import { tempDir, tempRepo } from '../helpers/temp.js'

const SLUG = 'export-limits'
const page = { title: 'Export limits', text: 'At most 1000 rows, by a decision of the team.' }

const PLACES = {
  confluence: {
    recipe: ['confluence-documents', '--value', 'space=ENG'],
    env: {
      ...{ CONFLUENCE_URL: 'https://example.atlassian.net', CONFLUENCE_EMAIL: 'ada@example.com' },
      CONFLUENCE_API_TOKEN: SECRET,
    },
    address: 'https://example.atlassian.net/wiki/spaces/ENG/pages/1',
    answer: ({ url }: Asked): Answer =>
      url.pathname.endsWith('/user/current')
        ? { json: { accountId: 'ada' } }
        : {
            json: {
              _links: { base: 'https://example.atlassian.net/wiki' },
              results: url.search.includes('nothing')
                ? []
                : [
                    {
                      ...{ title: page.title, version: { when: '2027-01-04T08:00:00.000Z' } },
                      ...{ body: { view: { value: `<p>${page.text}</p>` } } },
                      _links: { webui: '/spaces/ENG/pages/1' },
                    },
                  ],
            },
          },
  },
  notion: {
    recipe: ['notion-documents'],
    env: { NOTION_TOKEN: SECRET },
    address: 'https://www.notion.so/page-1',
    answer: ({ url, body }: Asked): Answer =>
      url.pathname.endsWith('/markdown')
        ? { json: { markdown: page.text } }
        : {
            json: {
              results: (body as { query: string }).query.includes('nothing')
                ? []
                : [
                    {
                      ...{ id: 'page-1', url: 'https://www.notion.so/page-1' },
                      last_edited_time: '2027-01-04T08:00:00.000Z',
                      properties: { Name: { type: 'title', title: [{ plain_text: page.title }] } },
                    },
                  ],
            },
          },
  },
}

it.each(Object.entries(PLACES))('cites a page of %s', async (place, one) => {
  const server = await standIn(one.answer)
  try {
    const repo = tempRepo({ 'export.js': 'module.exports = (rows) => rows.slice(0, 1000)\n' })
    const env = {
      ...{ ...isolatedClientEnv(), HOME: tempDir(), WHOLELOOP_HOME: tempDir() },
      ...{ ...one.env, ...towards(server.url) },
    }
    const wl = async (args: string[], extra: NodeJS.ProcessEnv = {}) => {
      const io = memoryIo(repo, { ...env, ...extra })
      const code = await run(args, io)
      return { code, out: io.stdout.join('\n'), err: io.stderr.join('\n') }
    }
    expect((await wl(['config', 'apply', ...one.recipe])).code).toBe(0)
    const started = await wl(['discover', 'start', SLUG, 'Why do exports stop?'])
    expect(started.out).toContain(`wl discover ask ${SLUG} ${place} "<query>"`)
    const ask = (query: string, extra?: NodeJS.ProcessEnv) =>
      wl(['discover', 'ask', SLUG, place, query], extra)

    const { code, out } = await ask('export limits')
    expect(code).toBe(0)
    for (const text of [page.title, page.text, one.address, 'Changed: 2027-01-04'])
      expect(out).toContain(text)
    // Nothing found is an answer, and a place that fails is not.
    expect(await ask('nothing')).toMatchObject({ code: 0, out: expect.stringMatching(/No page/) })
    const key = Object.keys(one.env).at(-1) ?? ''
    const failed = await ask('export limits', { [key]: '' })
    expect(failed).toMatchObject({ code: 1, out: expect.stringContaining('did not answer') })

    writeFileSync(
      join(repo, '.wholeloop', 'work', SLUG, 'brief.md'),
      `---
slug: ${SLUG}
type: brief
---
# Why do exports stop?

## Question
Why do exports stop?

## Answer
It was decided so.

## Findings
- Rows are cut. Source: export.js:1
- It was a decision. Source: ${place}, "${page.title}", ${one.address}

## Unknowns
Whether it still holds: ${place} did not answer the last question.
`,
    )
    const finished = await wl(['discover', 'finish', SLUG])
    expect(finished.code, finished.err).toBe(0)
    expect(started.out + out + failed.out + finished.out).not.toContain(SECRET)
  } finally {
    server.close()
  }
})
