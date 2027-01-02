// A headless plan reads the template from its own checkout, wherever the original is (#468).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { findRun } from '../../src/state/runs.js'
import { readRunFile } from '../../src/state/store.js'
import { run as git, tempDir } from '../helpers/temp.js'
import { fixture, idea } from './headless-fixture.js'

const TEMPLATE = '## Goal\n## Privacy\n<!-- Whose data? -->\n\n## Acceptance criteria\n## Checks\n'

it.each(['shared', 'personal'])('follows a %s template', async (whose) => {
  const f = await fixture()
  const outside = join(tempDir(), 'mine.md')
  if (whose === 'shared') {
    mkdirSync(join(f.root, 'docs'))
    writeFileSync(join(f.root, 'docs', 'spec.md'), TEMPLATE)
    await f.invoke(['config', 'set', 'spec-template', 'docs/spec.md', '--shared'])
    git(f.root, 'git', ['add', '-A'])
    git(f.root, 'git', ['commit', '--quiet', '-m', 'docs: share a spec template'])
    git(f.root, 'git', ['push', '--quiet', 'origin', 'main'])
  } else {
    writeFileSync(outside, TEMPLATE)
    await f.invoke(['config', 'set', 'spec-template', outside, '--user'])
  }
  await f.invoke([
    'policy',
    'grant',
    '--without-walls',
    '--until',
    'planned',
    '--preset',
    'overnight',
  ])
  const planned = await f.invoke(idea)
  expect(planned.result.stop, JSON.stringify(planned.result)).toMatchObject({ reason: 'person' })
  const run = findRun(f.store, f.root, planned.result.slug)
  expect(readRunFile(f.store, run?.id ?? '', 'template.md')).toBe(TEMPLATE)

  const turn = JSON.parse(readFileSync(f.log, 'utf8').split('\n')[0] ?? '{}')
  const copy = join('.wholeloop', 'work', planned.result.slug, 'template.md')
  expect(turn.prompt).toContain(
    `Follow ${copy}: keep the usual front matter, write every section it has`,
  )
  expect(turn.prompt).not.toContain(outside)
  const { permissions } = JSON.parse(turn.config)
  expect(JSON.stringify(permissions)).not.toContain(outside)
  expect(planned.result.turns[0]).toMatchObject({ step: 'plan', recorded: ['plan.checked'] })
  const approved = await f.invoke([
    'run',
    planned.result.slug,
    '--reply',
    'I approve the spec as written.',
  ])
  expect(approved.result, JSON.stringify(approved.result)).toMatchObject({ endpoint: 'planned' })
})
