// A branch that somebody wrote, with stand-ins of both code hosts, for the tests of its pull request (#592).
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { workFolder } from '../../src/workspace/paths.js'
import { run as sh } from '../helpers/temp.js'
import { PULL, project } from '../outcome/fixture.js'

export const BRANCH = 'feat/short-links'
export const SLUG = 'short-links'
export const NOT_BUILT = 'Not built with `wl`: no acceptance criteria or approval were recorded.'
export const SUMMARY = `# feat(links): shorten every link

Long links broke the lines of a message.

## What changes
- Every link has at most **20 characters**.

## How to try it
1. Send a message with a long link.
`
export const CHECK = { name: 'links', command: 'grep -q short links.txt' }

export function branch(options: Parameters<typeof project>[0] = {}) {
  const f = project({ checks: [CHECK], ...options })
  delete f.env.FAKE_GH_VIEW
  rmSync(f.env.GLAB_RECORD ?? '')
  const commit = (text: string, subject = 'feat(links): shorten links') => {
    writeFileSync(join(f.repo, 'links.txt'), text)
    sh(f.repo, 'git', ['add', 'links.txt'])
    sh(f.repo, 'git', ['commit', '--quiet', '-m', subject])
    return sh(f.repo, 'git', ['rev-parse', 'HEAD'])
  }
  sh(f.repo, 'git', ['switch', '--quiet', '-c', BRANCH])
  const first = commit('short\n')
  const path = join(workFolder(f.repo, SLUG), 'pr.md')
  const pushed = () =>
    sh(f.remote, 'git', ['for-each-ref', '--format=%(objectname)', `refs/heads/${BRANCH}`]) || null
  return {
    ...{ ...f, first, path, pushed },
    change: commit,
    summary: (text = SUMMARY) => writeFileSync(path, text),
    /** What the host has as the open pull request of the branch. */
    open: (body: string, isDraft = true) => {
      f.env.FAKE_GH_EXISTING = JSON.stringify([{ url: PULL, number: 7, isDraft, body }])
    },
    sent: (name: 'body.md' | 'edited.md') => readFileSync(join(f.gh.bin, name), 'utf8'),
  }
}
export type Branch = ReturnType<typeof branch>
export const opened = async (f: Branch) => {
  await f.ok('pr', 'start', BRANCH)
  f.summary()
  await f.ok('pr', SLUG)
  // The stand-in of GitLab keeps the merge request that it was given.
  if (existsSync(join(f.gh.bin, 'body.md'))) f.open(f.sent('body.md'))
}
