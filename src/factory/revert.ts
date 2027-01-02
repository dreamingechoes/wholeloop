// The way back from a merge that broke the default branch (#646). It is made in a checkout of its own
// and offered as a draft: going back is always allowed, and merging it needs a grant or a person.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { inCommit } from '../build/commit-checkout.js'
import { findHook, runCommitHooks } from '../build/hooks.js'
import { commitTree } from '../build/tree.js'
import { prepareWorktreeLinks } from '../build/worktree.js'
import { setupCommand } from '../check/chosen.js'
import { readConfig } from '../check/config.js'
import { hostFor } from '../hosts/index.js'
import { projectRunner, runProjectCommand } from '../integrations/project-runner.js'
import { CliError, EXIT } from '../shared/errors.js'
import { fetchBranch, git, kept, revision, treeOf } from '../shared/git.js'
import type { Io } from '../shared/io.js'
import { program } from '../shared/program.js'
import { wrap } from '../shared/text.js'
import type { RunState } from '../state/run-state.js'
import type { Merge } from './merge.js'

const SETUP_TIMEOUT = 15 * 60_000
const PUSH_TIMEOUT = 15 * 60_000
const SUBJECT = 72
const revertBranch = (slug: string) => `wl/revert-${slug}`

/** The person took the grant away, or stopped the factory, while this was being prepared. */
export class Held extends Error {}

const cannot = (message: string): never => {
  throw new CliError(message, EXIT.refused, 'take the merge back by hand.')
}

/** The commits of a merge as Git reverts them. */
function commitsOf(root: string, { commit = '', base, method }: Merge): string[] {
  const parents =
    git(root, ['rev-list', '--parents', '--max-count=1', commit]).split(' ').length - 1
  if (parents > 1) return ['--mainline', '1', commit]
  return [method === 'rebase' ? `${base}..${commit}` : commit]
}

function messageFor(root: string, merge: Merge): { subject: string; message: string } {
  const { commit = '', branch, checks = [] } = merge
  const first = git(root, ['log', '-1', '--format=%s', commit]).replace(/^revert:\s*/, '')
  const subject = `revert: ${first}`
  const fits = subject.length <= SUBJECT ? subject : `revert: take back ${commit.slice(0, 7)}`
  return {
    subject: fits,
    message: `${fits}\n\n${wrap(
      `This reverts commit ${commit}. The pipeline of ${branch} failed after its merge${checks.length ? `: ${checks.join(', ')}` : ''}. The commit before it had passed.`,
    )}\n`,
  }
}

/** The project's own hooks can need what a checkout does not have, so it is prepared like a build. */
async function prepared(root: string, checkout: string, io: Io): Promise<void> {
  if (!findHook(checkout, 'pre-commit') && !findHook(checkout, 'commit-msg')) return
  const config = readConfig(checkout)
  prepareWorktreeLinks(root, checkout, config)
  const setup = setupCommand(config, checkout)
  if (!setup) return
  const env = { ...io.env, PWD: checkout, INIT_CWD: checkout }
  const { exitCode, timedOut } = await runProjectCommand(
    setup.command,
    { cwd: checkout, env, timeoutMs: SETUP_TIMEOUT },
    projectRunner(checkout, io.env),
    'setup',
  )
  if (exitCode !== 0 || timedOut) cannot(`The setup failed before its commit: ${setup.command}.`)
}

/** Opens the draft that takes a merge back, or finds the one that an interrupted pass left. */
export async function openRevert(
  root: string,
  io: Io,
  { slug }: Pick<RunState, 'slug'>,
  merge: Merge,
  /** Why it cannot leave this computer now. */
  look: () => string | null,
): Promise<{ url: string; number: number; head: string }> {
  const goesOn = () => {
    const held = look()
    if (held) throw new Held(held)
  }
  const { branch: main, commit = '', checks = [], url } = merge
  const host = hostFor(root, io.env, url)
  const branch = revertBranch(slug)
  const headOf = () =>
    fetchBranch(root, branch).ok ? revision(root, `refs/remotes/origin/${branch}`) : null
  const [open] = host.listOpen(branch, main)
  const pushed = headOf()
  if (open && pushed) return { url: open.url, number: open.number, head: pushed }
  if (!fetchBranch(root, main).ok) cannot(`origin/${main} could not be read.`)
  const from = revision(root, `refs/remotes/origin/${main}`) ?? cannot(`${main} has no commit.`)
  const { subject, message } = messageFor(root, merge)
  const head = await inCommit(
    root,
    from,
    { prefix: 'wl-revert-', name: 'base' },
    async (checkout) => {
      await prepared(root, checkout, io)
      try {
        execFileSync(program('git'), kept('revert', '--no-commit', ...commitsOf(root, merge)), {
          cwd: checkout,
          stdio: ['ignore', 'pipe', 'pipe'],
        })
      } catch {
        cannot(`Later commits of ${main} change the same lines, so Git cannot take it back alone.`)
      }
      const tree = git(checkout, ['write-tree'])
      if (tree === treeOf(checkout, from)) cannot(`${main} no longer has the change.`)
      // Without this Git would say that a revert is still in progress when the hooks run.
      git(checkout, ['revert', '--quit'])
      if (pushed && treeOf(root, pushed) === tree) return pushed
      if (pushed) cannot(`The branch ${branch} already exists with something else.`)
      const hooked = runCommitHooks(
        checkout,
        tree,
        message,
        { retry: 'the revert by hand.', message: 'write the message of the revert by hand.' },
        io.env,
      )
      const made = commitTree(checkout, tree, hooked.message)
      goesOn()
      execFileSync(
        program('git'),
        kept('push', '--quiet', 'origin', `${made}:refs/heads/${branch}`),
        {
          cwd: checkout,
          env: { ...io.env, GIT_TERMINAL_PROMPT: '0' },
          timeout: PUSH_TIMEOUT,
          stdio: ['ignore', 'pipe', 'pipe'],
        },
      )
      return made
    },
  )
  const folder = mkdtempSync(join(tmpdir(), 'wl-revert-body-'))
  try {
    const bodyFile = join(folder, 'body.md')
    writeFileSync(
      bodyFile,
      [
        '## Why',
        '',
        `The pipeline of ${main} failed after the merge of ${url}${checks.length ? `: ${checks.join(', ')}` : ''}. The commit before it had passed.`,
        '',
        '## What changes',
        '',
        `It takes back ${commit}, and nothing else.`,
        '',
        '## Verification',
        '',
        'The checks of this pull request say whether the branch works again without that change.',
        '',
      ].join('\n'),
    )
    goesOn()
    const created = host.create({ branch, base: main, title: subject, bodyFile, draft: true })
    return { ...created, head }
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
}
