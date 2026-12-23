// A description in the person's own shape carries the same evidence, and keeps it (#468).
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { fillTemplate } from '../../src/pr/template.js'
import { repeatCommittedBuild, SLUG } from '../helpers/flow.js'
import { tempDir } from '../helpers/temp.js'

const build = repeatCommittedBuild()
const url = 'https://github.com/example/fixture/pull/7'

async function mine(text: string) {
  const { io, gh } = await build()
  const file = join(tempDir(), 'mine.md')
  writeFileSync(file, text)
  const invoke = async (args: string[], env: NodeJS.ProcessEnv = {}) => {
    const out = io(env)
    const code = await run(args, out)
    return { code, out: out.stdout.join('\n'), err: out.stderr.join('\n') }
  }
  const chosen = await invoke(['config', 'set', 'pr-template', file, '--user'])
  expect(chosen.code, chosen.err).toBe(0)
  const update = async (body: string) => {
    const env = { FAKE_GH_EXISTING: JSON.stringify([{ url, number: 7, isDraft: true, body }]) }
    const updated = await invoke(['pr', SLUG, '--update'], env)
    expect(updated.code, updated.err).toBe(0)
    return { ...updated, body: readFileSync(join(gh.bin, 'edited.md'), 'utf8') }
  }
  return { file, invoke, update, opened: () => readFileSync(join(gh.bin, 'body.md'), 'utf8') }
}

it('keeps every recorded result, the edits of the team and the shape it was opened with', async () => {
  const f = await mine('## Why\n<!-- The reason. -->\n\n## Risks\n<!-- What can go wrong? -->\n')
  expect((await f.invoke(['pr', SLUG])).code).toBe(0)
  const original = f.opened()
  expect(original).toMatch(/^## Why\n\nTitles never contain repeated spaces\.\n\n## Risks\n/)
  const evidence = [
    '### Acceptance criteria',
    'test "collapses spaces" passed in test',
    '### Checks',
    '| test | passed |',
    '`titles.js`: modified',
    '**Approvals:**',
    '<details><summary>Full spec</summary>',
  ]
  const under = original.split('## wholeloop\n')[1]
  for (const result of evidence) expect(under).toContain(result)

  const edited = original.replace(
    /## Risks\n[\s\S]*?(?=## wholeloop)/,
    '## Risks\n\nNone found.\n\n',
  )
  writeFileSync(f.file, '## Something else\n')
  const refreshed = await f.update(edited)
  expect(refreshed.body).toContain('## Risks\n\nNone found.')
  expect(refreshed.body).not.toContain('## Something else')
  for (const result of evidence) expect(refreshed.body).toContain(result)

  rmSync(f.file)
  const again = await f.update(refreshed.body)
  expect(again.body).toContain('## Risks\n\nNone found.')
  expect(again.out).not.toContain('cannot be used')
})

it.each(['Checks', 'How it was checked', 'How has this been tested?'])(
  'puts the results under "%s"',
  (heading) => {
    const filled = fillTemplate(
      `## Why\n\n## ${heading}\n`,
      'A reason.\n\n## Checks\nAll passed.\n',
    )
    expect(filled).toBe(`## Why\n\nA reason.\n\n## ${heading}\n\nAll passed.\n\n## wholeloop\n`)
  },
)

it('opens with the built-in shape, and says so, when the template cannot be used', async () => {
  const f = await mine('## Why\n')
  rmSync(f.file)
  const opened = await f.invoke(['pr', SLUG])
  expect(opened.code, opened.err).toBe(0)
  expect(opened.out).toContain(
    `The pull request template ${f.file} cannot be used: it is missing or cannot be read. The description uses the built-in shape.`,
  )
  expect(f.opened()).toMatch(/^Titles never contain repeated spaces\.\n\n## Changes\n/)
})
