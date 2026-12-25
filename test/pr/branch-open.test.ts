// The pull request of a branch that wl did not build, from its follow-ups to its merge (#592).
import { existsSync, mkdirSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { writeExecutable } from '../../measure/smoke/executable.js'
import { branchBlock, branchBody, withBlock } from '../../src/pr/block.js'
import { listRuns } from '../../src/state/runs.js'
import { run as sh } from '../helpers/temp.js'
import { MERGE_REQUEST, PULL, PURPOSE } from '../outcome/fixture.js'
import { BRANCH, branch, opened, SLUG, SUMMARY } from './branch-fixture.js'

describe('a pull request that is open', () => {
  it('needs the checks again after a new commit', async () => {
    const f = branch()
    await opened(f)
    const next = f.change('short and tidy\n', 'fix(links): tidy the text')
    const refused = await f.wl('pr', SLUG, '--update')
    expect(refused.code).toBe(3)
    expect(refused.err).toContain(`the checks ran on ${f.first.slice(0, 7)}`)
    expect(refused.err).toContain(`wl pr start ${BRANCH}`)
    expect(f.pushed()).toBe(f.first)
    await f.ok('pr', 'start', BRANCH)
    expect(await f.ok('next')).toContain('has a follow-up commit')
    expect(await f.ok('pr', SLUG)).toContain('Updated the part of wl')
    expect(f.pushed()).toBe(next)
    expect(f.sent('edited.md')).toContain(`They ran on \`${next.slice(0, 7)}\``)
    expect(f.sent('edited.md')).toContain('fix(links): tidy the text')
    expect(f.state(SLUG)).toMatchObject({ phase: 'in review', pr: { head: next } })
    expect(listRuns(f.store, { repo: f.repo })).toHaveLength(1)
  })

  it('keeps every word that a person wrote, also in one opened by hand', async () => {
    const f = branch()
    f.open('My own words.\r\n\r\n## Notes\r\nAsk me first.')
    await f.ok('pr', 'start', BRANCH, '--issue', '5')
    // The description of the host is the one that counts, so no summary is asked for.
    expect(await f.ok('pr', SLUG)).toContain('Updated the part of wl')
    const first = f.sent('edited.md')
    expect(first).toMatch(/^My own words\.\n\n## Notes\nAsk me first\.\n\n## wholeloop\n/)
    expect(first).toContain('Closes #5')
    f.open(first)
    expect(await f.ok('pr', SLUG)).toContain('is up to date')
    f.open(`${first}\nAdded below.\n`.replace('My own words.', 'Other words.'))
    f.change('short and tidy\n')
    await f.ok('pr', 'start', BRANCH)
    await f.ok('pr', SLUG)
    const second = f.sent('edited.md')
    expect(second).toMatch(/^Other words\.[\s\S]*Ask me first\.[\s\S]*Added below\.\n$/)
    expect(second.match(/^## wholeloop$/gm)).toHaveLength(1)
  })

  it('is marked ready by the person, and never by a policy or with nobody there', async () => {
    const f = branch()
    await opened(f)
    expect((await f.wl('pr', SLUG, '--ready', '--by', 'policy')).code).toBe(2)
    expect((await f.wl('pr', SLUG, '--update', '--section', 'x', '--note', 'y')).code).toBe(2)
    expect(await f.ok('pr', SLUG, '--ready')).toContain('Marked the pull request ready')
    f.env.WHOLELOOP_HEADLESS = '1'
    const alone = await f.wl('pr', SLUG)
    expect(alone.code).not.toBe(0)
    expect(alone.err).toContain('ask the person to decide')
  })

  it('is reviewed by the name of its work, and says so', async () => {
    const f = branch()
    await f.ok('pr', 'start', BRANCH)
    const { review } = JSON.parse(await f.ok('review', 'start', SLUG, '--json'))
    expect(review.head).toBe(f.first)
    await f.ok('review', 'finish', review.id)
    f.summary()
    await f.ok('pr', SLUG)
    expect(f.sent('body.md')).toContain(
      `\`wl\` reviewed \`${f.first.slice(0, 7)}\` and recorded 0 findings.`,
    )
    // A review says nothing of a commit that came after it.
    f.open(f.sent('body.md'))
    f.change('short and tidy\n')
    await f.ok('pr', 'start', BRANCH)
    await f.ok('pr', SLUG)
    expect(f.sent('edited.md')).not.toContain('reviewed')
  })
})

it('reads what the host says of it with --status', async () => {
  const f = branch({ host: 'gitlab' })
  await opened(f)
  const status = JSON.parse(await f.ok('pr', SLUG, '--status', '--json'))
  expect(status).toMatchObject({ slug: SLUG, observation: { url: MERGE_REQUEST, state: 'OPEN' } })
})

describe('after the merge', () => {
  it.each(['github', 'gitlab'] as const)('goes on with release and learn on %s', async (host) => {
    const f = branch({ host })
    await opened(f)
    expect((await f.wl('learn', SLUG)).err).toContain('is not merged yet')
    f.says('OPEN')
    expect((await f.wl('release', SLUG)).err).toContain('is still open')
    f.says('MERGED')
    const notes = await f.ok('release', SLUG)
    expect(notes).toContain('Not built with wl')
    expect(f.state(SLUG)).toMatchObject({ phase: 'released', merge: { commit: f.commit } })
    // The change is known, so only its purpose is new.
    await f.ok('learn', 'start', SLUG, PURPOSE)
    expect(f.state(SLUG)?.outside?.purpose).toBe(PURPOSE)
    expect(listRuns(f.store, { repo: f.repo })).toHaveLength(1)
    await f.ok('clean', SLUG)
    expect(sh(f.repo, 'git', ['branch', '--list', BRANCH])).toContain(BRANCH)
  })

  it('reads the merge itself when it is measured first', async () => {
    const f = branch()
    await f.ok('pr', 'start', BRANCH)
    expect((await f.wl('learn', 'start', SLUG, PURPOSE)).err).toContain('is not proposed yet')
    f.summary()
    await f.ok('pr', SLUG)
    f.says('MERGED')
    await f.ok('learn', 'start', 'any-other-name', '--change', '7', PURPOSE)
    expect(f.state(SLUG)).toMatchObject({ phase: 'released', outside: { purpose: PURPOSE } })
    expect(f.state('any-other-name')).toBeNull()
  })

  it('says what the host answered when it cannot read the merge', async () => {
    const f = branch()
    await opened(f)
    const bin = join(f.temp, 'failing')
    mkdirSync(bin)
    writeExecutable(
      join(bin, 'gh'),
      '#!/bin/bash\nif [[ $1:$2 == pr:view ]]; then echo "HTTP 403: not allowed" >&2; exit 1; fi\n',
    )
    f.env.PATH = `${bin}${delimiter}${f.env.PATH}`
    const released = await f.wl('release', SLUG)
    expect(released.code).toBe(3)
    expect(released.err).toContain(`gh could not read ${PULL}: HTTP 403: not allowed`)
    expect(released.err).toContain(`Next: wl release ${SLUG}, once the cause is fixed.`)
    const measured = await f.wl('learn', 'start', SLUG, PURPOSE)
    expect(measured.code).toBe(3)
    expect(measured.err).toContain('Could not read the pinned pull request')
    expect(f.state(SLUG)?.phase).toBe('in review')
  })

  it('stops waiting for one that was closed, or that the person drops', async () => {
    const f = branch()
    await opened(f)
    f.says('CLOSED')
    expect((await f.wl('release', SLUG)).code).toBe(1)
    expect(f.state(SLUG)?.phase).toBe('closed')
    const g = branch()
    await g.ok('pr', 'start', BRANCH)
    expect(await g.ok('next')).toContain(`wl pr ${SLUG}`)
    expect(await g.ok('status')).toContain('not built with wl')
    g.summary()
    expect(await g.ok('open', SLUG, '--print')).toBe(SUMMARY.trimEnd())
    expect(await g.ok('drop', SLUG, 'Not needed')).not.toContain('git branch -D')
    // Starting again goes on with the same name and the text that was written.
    await g.ok('pr', 'start', BRANCH)
    expect(await g.ok('pr', SLUG)).toContain('Opened a draft')
    expect(existsSync(join(g.repo, 'links.txt'))).toBe(true)
  })
})

describe('the description', () => {
  const block = branchBlock({
    ...{ commit: 'abcdef1234', commits: ['abcdef1 feat: x'] },
    checks: [{ name: 'test', passed: true }],
  })
  const summary = 'Long links.\n\n## What changes\n- Shorter.\n\n## How to try it\n1. Send one.\n'

  it('fills the template of the repository and loses nothing that has no place in it', () => {
    const body = branchBody(summary, '## Why\n\n## What\n\n## Testing\n\n## Screenshots\n', block)
    expect(body).toMatch(/## Why\n\nLong links\./)
    expect(body).toMatch(/## Testing\n\n[\s\S]*Listed at the end of this description/)
    expect(body).toContain('the person provides screenshots')
    const small = branchBody(summary, '## Why\n', block)
    expect(small).toContain('1. Send one.')
    expect(small).not.toContain('Listed at the end')
    // The next update replaces the part of wl, and the rest has to be out of it.
    expect(withBlock(small, '## wholeloop')).toContain('1. Send one.')
  })

  it('ends its part at the next heading when somebody removed the mark', () => {
    const edited = `Mine\n\n${block.replace(/<!--.*-->/, '')}\n\n## After\nMine too`
    expect(withBlock(edited, '## wholeloop\nnew')).toBe(
      'Mine\n\n## wholeloop\nnew\n\n## After\nMine too\n',
    )
  })

  it('shortens a long list of commits', () => {
    const many = Array.from({ length: 60 }, (_, index) => `abc${index} feat: ${index}`)
    const text = branchBlock({ commit: 'abcdef1234', commits: many, checks: [] })
    expect(text.match(/^- abc/gm)).toHaveLength(50)
    expect(text).toContain('- And 10 more.')
  })
})
