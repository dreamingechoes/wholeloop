// A build records why it had to fix its own check, only while it is building (#116).
import { writeFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { findRun } from '../../src/state/runs.js'
import { specPath } from '../../src/workspace/paths.js'
import { committedBuild, SLUG, SPEC } from '../helpers/flow.js'
import { memoryIo } from '../helpers/io.js'
import { IN_CHECKOUT, tempDir, tempRepo } from '../helpers/temp.js'

const NOTE = 'Prices are stored in cents, so compare them as integers.'

describe('wl build note', () => {
  it('records a note while building, in text and JSON', async () => {
    const repo = tempRepo({
      ...IN_CHECKOUT,
      'package.json': JSON.stringify({ name: 'fixture', scripts: { test: 'node -e ""' } }),
    })
    const store = tempDir()
    const io = () => memoryIo(repo, { ...process.env, WHOLELOOP_HOME: store })
    await run(['plan', 'start', SLUG, '--type', 'fix', 'Collapse spaces'], io())
    writeFileSync(specPath(repo, SLUG), SPEC)

    // Before the build starts there is nothing to note against.
    const early = io()
    expect(await run(['build', 'note', SLUG, NOTE], early)).toBe(3)
    expect(early.stderr.join('')).toBe(
      `${SLUG} is planning: a note is recorded while building, before its commit.\nNext: wl build start ${SLUG}`,
    )

    expect(await run(['plan', 'approve', SLUG], io())).toBe(0)
    expect(await run(['build', 'start', SLUG], io())).toBe(0)
    const out = io()
    expect(await run(['build', 'note', SLUG, NOTE], out)).toBe(0)
    expect(out.stdout).toEqual([`Noted for ${SLUG}: ${NOTE}`])
    const json = io()
    expect(await run(['build', 'note', SLUG, 'Second cause.', '--json'], json)).toBe(0)
    expect(JSON.parse(json.stdout.join(''))).toMatchObject({
      schema: 'wholeloop/build-note@1',
      slug: SLUG,
      note: 'Second cause.',
    })
    expect(findRun(store, repo, SLUG)?.notes).toEqual([NOTE, 'Second cause.'])

    // A cause up to 300 characters fits; the limit is in the refusal (#246).
    const long = 'x'.repeat(300)
    expect(await run(['build', 'note', SLUG, long], io())).toBe(0)
    const over = io()
    expect(await run(['build', 'note', SLUG, `${long}x`], over)).toBe(2)
    expect(over.stderr.join('')).toContain('A note is one line of at most 300 characters.')
  })

  it('refuses after the commit', async () => {
    const { io } = await committedBuild()
    const out = io()
    expect(await run(['build', 'note', SLUG, NOTE], out)).toBe(3)
    expect(out.stderr.join('')).toBe(
      `${SLUG} is committed: a note is recorded while building, before its commit.\nNext: record a note during a build, before wl build commit.`,
    )
  })

  it.each([
    ['no text', [SLUG]],
    ['an empty note', [SLUG, '  ']],
    ['two lines', [SLUG, 'one\ntwo']],
    ['a note too long', [SLUG, 'x'.repeat(301)]],
  ])('refuses %s as a usage error', async (_name, args) => {
    // The text is checked before the run is read, so no build is needed.
    const io = memoryIo(tempRepo(), { ...process.env, WHOLELOOP_HOME: tempDir() })
    expect(await run(['build', 'note', ...args], io)).toBe(2)
  })
})
