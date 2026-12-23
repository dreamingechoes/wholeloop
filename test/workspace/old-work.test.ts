// Work that started inside the repository ends there, and its folders go only when the person says
// so (#463).
import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { findRun } from '../../src/state/runs.js'
import { SLUG, SPEC, titleTests } from '../helpers/flow.js'
import { COLLAPSE, FIXED, person, usedRepository } from '../helpers/own-folder.js'

const MERGED = JSON.stringify({
  state: 'MERGED',
  title: 'fix(titles): collapse spaces',
  url: 'https://github.com/example/fixture/pull/7',
  mergedAt: '2026-12-01T09:30:00Z',
  mergeCommit: { oid: 'abcdef1234567890' },
})

it('finishes in the repository what started there, then offers its folders', async () => {
  const who = person()
  const repo = await usedRepository(who)
  const old = who.io(repo, { WHOLELOOP_WORKSPACE: 'repository' })
  expect(await run(['plan', 'start', SLUG, '--type', 'fix', 'Collapse spaces'], old)).toBe(0)
  const folder = join(repo, '.wholeloop', 'work', SLUG)
  writeFileSync(join(folder, 'spec.md'), SPEC)
  writeFileSync(join(folder, 'notes.sh'), 'true\n')
  // From here on the person's own folder is in force.
  await who.wl(repo, 'plan', 'approve', SLUG)
  const { worktree } = JSON.parse(await who.wl(repo, 'build', 'start', SLUG, '--json'))
  expect(worktree).toBe(join('.wholeloop', 'worktrees', SLUG))
  const work = join(repo, worktree)
  writeFileSync(join(work, 'titles.test.js'), titleTests(COLLAPSE))
  writeFileSync(join(work, 'titles.js'), FIXED)
  await who.wl(work, 'check', '--for', SLUG)
  await who.wl(work, 'build', 'commit', SLUG, '--message', 'fix(titles): collapse spaces')
  expect(await who.wl(repo, 'plan', 'start', 'trim-tabs', 'Trim tabs')).toContain(who.projects)
  const both = '.wholeloop/work and .wholeloop/worktrees'
  expect(await who.wl(repo, 'clean')).toContain(`${both}: still in use by ${SLUG} (committed).`)
  const refused = who.io(repo)
  expect(await run(['clean', '--old-folders'], refused)).toBe(3)
  expect(refused.stderr.join('\n')).toContain(`Still in use: ${SLUG} (committed).`)
  await who.wl(repo, 'pr', SLUG)
  expect(await run(['release', SLUG], who.io(repo, { FAKE_GH_VIEW: MERGED }))).toBe(0)
  expect(findRun(who.store, repo, SLUG)?.phase).toBe('released')
  expect(await who.wl(repo, 'clean')).toContain('its build checkout is still there')
  await who.wl(repo, 'clean', SLUG)
  const doctor = who.io(repo)
  await run(['doctor'], doctor)
  expect(doctor.stdout.join('\n')).toContain(`no open work needs ${both}; run wl clean`)
  expect(await who.wl(repo, 'clean')).toBe(
    [
      `No open work needs ${both}.`,
      'wl did not write these files in it:',
      `  .wholeloop/work/${SLUG}/notes.sh`,
      'Next: keep any file you want, then remove the rest with wl clean --old-folders.',
    ].join('\n'),
  )
  expect(existsSync(folder)).toBe(true)
  expect(await who.wl(repo, 'clean', '--old-folders')).toBe(`Removed ${both}.`)
  expect(existsSync(join(repo, '.wholeloop'))).toBe(false)
  expect(await who.wl(repo, 'clean')).toContain('There is no old work folder')
})

it.each([
  ['shows the folder', [], {}, 0, 'Work: '],
  [
    'opens it in the editor',
    ['--editor'],
    { VISUAL: 'echo opened >"$OPENED"; test -d' },
    0,
    'Work: ',
  ],
  ['says what to set without an editor', ['--editor'], { VISUAL: '', EDITOR: '' }, 3, 'Neither'],
  ['says when the editor fails', ['--editor'], { VISUAL: 'false' }, 1, 'could not open'],
])('wl open %s', async (_name, flags, env, code, text) => {
  const who = person()
  const repo = await usedRepository(who)
  await who.wl(repo, 'plan', 'start', 'trim-tabs', 'Trim tabs')
  const opened = join(who.projects, 'opened')
  const io = who.io(repo, { ...env, OPENED: opened })
  expect(await run(['open', 'trim-tabs', ...flags], io)).toBe(code)
  expect([...io.stdout, ...io.stderr].join('\n')).toContain(text)
  expect(existsSync(opened)).toBe(_name.startsWith('opens'))
})
