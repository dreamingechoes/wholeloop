// What a reviewer reads first: the shape that wl asks for, and where each part goes.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { run as cli } from '../../src/cli/run.js'
import { parseSpec } from '../../src/plan/spec.js'
import { pullRequestBody } from '../../src/pr/body.js'
import { openSummary, summaryProblems } from '../../src/pr/summary.js'
import { fillTemplate } from '../../src/pr/template.js'
import { builtInTemplate } from '../../src/templates/sections.js'
import { committedBuild, SLUG } from '../helpers/flow.js'
import { tempDir } from '../helpers/temp.js'
import { run, specText } from './body-fixture.js'

const good = `Repeated spaces made titles **hard to scan**.

## What changes
- \`tidy\` keeps one space.

## How to try it
1. Run \`npm start\`.
2. Write a title with two spaces.

## Alternatives rejected
- **A setting:** nobody asked for two behaviours.
`
const without = (title: string) => good.replace(new RegExp(`## ${title}\n(?:.+\n)+`), '')

it.each([
  ['', good],
  ['', without('Alternatives rejected')],
  ['', good.replace('`tidy`', '`<details>`')],
  ['does not begin', good.replace(/^.+\n/, '')],
  ['has 600 characters and the limit is 500', good.replace(/^.+/, 'x'.repeat(600))],
  ['"## What changes" is empty', without('What changes')],
  ['"## What changes" is not a list', good.replace('- `tidy`', '`tidy`')],
  ['"## How to try it" is empty', without('How to try it')],
  ['does not know the heading Checks', `${good}\n## Checks\nAll passed.\n`],
  ['a heading is there twice', `${good}\n## What changes\n- More.\n`],
  ['folds text with HTML', `${good}\n</details>\n`],
])('says what is missing: %s', (problem, text) => {
  const problems = summaryProblems(text)
  if (problem) expect(problems.join('; ')).toContain(problem)
  else expect(problems).toEqual([])
})

it('leaves headings that are not ready yet, and never replaces what is there', () => {
  const file = join(tempDir(), 'work', 'summary.md')
  openSummary(file)
  expect(summaryProblems(readFileSync(file, 'utf8'))).toHaveLength(3)
  writeFileSync(file, good)
  openSummary(file)
  expect(readFileSync(file, 'utf8')).toBe(good)
})

const tracker = { id: '7', title: 'Titles', body: '', url: 'https://tracker.invalid/7' }
const decision = { id: 'policy-1', heard: 'policy', evidence: 'Checked.' }
const body = (summary: string | null) =>
  pullRequestBody({
    spec: parseSpec(specText),
    specText,
    summary,
    trackerReference: 'Closes #7',
    files: [{ path: 'titles.js', status: 'M', insertions: 1, deletions: 1 }],
    others: [],
    run: {
      ...run,
      tracker,
      policyDecisions: [
        { ...decision, point: 'spec' },
        { ...decision, point: 'result' },
      ],
    } as never,
  })

it('begins with what it closes and the summary, and keeps the records in sight', () => {
  const text = body(good.replace('1. Run', '- [ ] Run'))
  expect(text).toMatch(
    /^Closes #7\n\nRepeated spaces made titles \*\*hard to scan\*\*\.\n\n## What/,
  )
  expect(text.match(/Closes #7/g)).toHaveLength(1)
  expect([...text.matchAll(/^## (.+)$/gm)].map(([, title]) => title)).toEqual([
    ...['What changes', 'How to try it', 'Alternatives rejected', 'Changed files'],
    ...['Acceptance criteria', 'Checks', 'Policy decisions'],
    // The spec that is folded at the end has its own.
    ...['Goal', 'Acceptance criteria', 'Checks'],
  ])
  expect(text).toContain('Steps for the reviewer. `wl` did not run them.\n\n- Run `npm start`.')
  expect(text).toContain(
    'Decided by a policy, and not by a person: spec, result.\n\n<details><summary>What each decision',
  )
  expect(text).not.toContain('Repeated spaces made titles hard to scan, so they')
})

it('stays complete without a summary', () => {
  const text = body(null)
  expect(text).toMatch(
    /^Repeated spaces made titles hard to scan, so they collapse to one\.\n\n## Changes/,
  )
  expect(text.trimEnd()).toMatch(/Closes #7$/)
})

it('puts each part where the template of the repository has it', () => {
  const text = fillTemplate('## Why\n\n## What changes\n\n## Testing\n\n## Issue\n', body(good))
  const [, why, what, testing, issue] = text.split(
    /^## (?:Why|What changes|Testing|Issue|wholeloop)$/m,
  )
  expect(why).toContain('**hard to scan**')
  expect(what).toContain('`tidy` keeps one space.')
  expect(what).toContain('`titles.js`: modified')
  expect(testing).toContain('2. Write a title with two spaces.')
  expect(testing).toContain('| test | passed |')
  expect(issue).toContain('Closes #7')
  expect(text).toContain('**A setting:**')
})

it('fills every part of the built-in template, so a copy of it loses nothing', () => {
  const text = fillTemplate(builtInTemplate('pull-request'), body(good))
  const titles = [...text.matchAll(/^## (.+)$/gm)].map(([, title]) => title)
  expect(titles).toEqual(expect.arrayContaining(['What changes', 'How to try it']))
  for (const part of ['**hard to scan**', '`tidy` keeps', '2. Write a title', '**A setting:**'])
    expect(text.split(part)).toHaveLength(2)
  expect(text).not.toMatch(/^## .+\n+(?=## )/m)
})

it('asks for it when the checks passed, and opens the pull request with what was written', async () => {
  const { repo, gh, io } = await committedBuild()
  const wl = async (...args: string[]) => {
    const call = io()
    expect(await cli(args, call), call.stderr.join('\n')).toBe(0)
    return call.stdout.join('\n')
  }
  await wl('build', 'start', SLUG)
  writeFileSync(join(repo, 'NOTES.md'), 'One space.\n')
  await wl('check', '--for', SLUG)
  const file = `.wholeloop/work/${SLUG}/summary.md`
  const asked = `Write ${file} for the reviewer before the commit.`
  expect(await wl('build', 'finish', SLUG)).toContain(asked)
  // The headings alone are not a summary.
  expect(await wl('build', 'finish', SLUG)).toContain(asked)
  writeFileSync(join(repo, file), good)
  expect(await wl('build', 'finish', SLUG)).not.toContain(asked)
  await wl('build', 'commit', SLUG, '--message', 'docs: note the rule')
  // What was committed counts, and not a later change of the file.
  writeFileSync(join(repo, file), 'Something else.\n')
  await wl('pr', SLUG)
  expect(readFileSync(join(gh.bin, 'body.md'), 'utf8')).toMatch(
    /^Repeated spaces made titles \*\*hard to scan\*\*\.\n\n## What changes\n/,
  )
})
