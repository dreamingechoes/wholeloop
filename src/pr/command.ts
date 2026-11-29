// wl pr <slug>: push the build branch and open a draft pull request, only when the person asks
// (#11). gh and git run through execFile with explicit arguments; the body goes through a file.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadRun } from '../build/context.js'
import { parse } from '../cli/args.js'
import type { Command } from '../cli/commands.js'
import { CliError, EXIT } from '../cli/errors.js'
import { printJson } from '../cli/output.js'
import { parseSpec } from '../plan/spec.js'
import { defaultBranch, git, isClean, remoteUrl } from '../shared/git.js'
import { appendEvent, readRunFile } from '../state/store.js'
import { pullRequestBody } from './body.js'

const USAGE = 'wl pr <slug> [--ready] [--json]'

function gh(cwd: string, env: NodeJS.ProcessEnv, args: string[]): string {
  return execFileSync('gh', args, {
    cwd,
    env,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim()
}

function requireGh(cwd: string, env: NodeJS.ProcessEnv): void {
  try {
    gh(cwd, env, ['auth', 'status'])
  } catch (error) {
    const missing = (error as NodeJS.ErrnoException).code === 'ENOENT'
    throw new CliError(
      missing
        ? 'The GitHub CLI (gh) is not installed. Install it from https://cli.github.com and run gh auth login.'
        : 'gh is not signed in. Run gh auth login, then try again.',
      EXIT.refused,
    )
  }
}

export const prCommand: Command = {
  summary: 'Open a draft pull request for a committed build',
  async run(args, io) {
    const { values, positionals } = parse(
      args,
      { ready: { type: 'boolean' }, json: { type: 'boolean' } },
      USAGE,
      true,
    )
    const { root, store, run } = loadRun(io, positionals[0], USAGE)
    if (!run.commit || !run.branch)
      throw new CliError(
        `${run.slug} has no committed build. Finish it with /wl-build ${run.slug}.`,
        EXIT.refused,
      )
    // Read from the run's events, never recomputed, so a changed branch pattern cannot break it.
    const branch = run.branch
    try {
      git(root, ['merge-base', '--is-ancestor', run.commit, branch])
    } catch {
      throw new CliError(`The committed build of ${run.slug} is not on ${branch}.`, EXIT.refused)
    }
    if (!isClean(root))
      throw new CliError(
        'Commit or stash your uncommitted changes before opening a pull request.',
        EXIT.refused,
      )
    if (!remoteUrl(root))
      throw new CliError('This repository has no origin remote to push to.', EXIT.refused)
    requireGh(root, io.env)

    const existing = JSON.parse(
      gh(root, io.env, [
        'pr',
        'list',
        '--head',
        branch,
        '--state',
        'open',
        '--json',
        'url,number',
      ]) || '[]',
    ) as { url: string; number: number }[]
    const open = existing[0]
    if (open) {
      if (!run.pr)
        appendEvent(store, run.id, root, { type: 'pr.opened', url: open.url, number: open.number })
      if (values.json)
        printJson(io, 'wholeloop/pr@1', {
          url: open.url,
          number: open.number,
          draft: null,
          existing: true,
        })
      else io.out(`A pull request is already open: ${open.url}`)
      return EXIT.ok
    }

    // Never a force push: an unexpected remote state stops here for the person to look at.
    try {
      git(root, ['push', '--quiet', '--set-upstream', 'origin', branch])
    } catch {
      throw new CliError(
        `The push of ${branch} was rejected, probably because the remote branch has changed. Look at it before trying again; wl never force-pushes.`,
        EXIT.refused,
      )
    }
    const specText = readRunFile(store, run.id, 'spec.md') ?? ''
    const spec = parseSpec(specText)
    const dir = mkdtempSync(join(tmpdir(), 'wl-pr-'))
    try {
      const bodyFile = join(dir, 'body.md')
      writeFileSync(bodyFile, pullRequestBody(spec, specText, run))
      let created: string
      try {
        created = gh(root, io.env, [
          'pr',
          'create',
          ...(values.ready ? [] : ['--draft']),
          '--base',
          defaultBranch(root),
          '--head',
          branch,
          '--title',
          // The commit's subject, so a squash merge keeps the Conventional Commit line (#30).
          git(root, ['log', '-1', '--format=%s', run.commit]),
          '--body-file',
          bodyFile,
        ])
      } catch (error) {
        // The branch is already pushed. Running wl pr again pushes nothing new and retries only
        // the creation, so a failure here never leaves the person with work to undo.
        const detail = String((error as { stderr?: unknown }).stderr ?? '').trim()
        throw new CliError(
          `${branch} is pushed, but gh could not open the pull request${detail ? `: ${detail}` : '.'}\nRun wl pr ${run.slug} again once the cause is fixed.`,
          EXIT.refused,
        )
      }
      const url = created.split('\n').at(-1) as string
      const number = Number(/\/pull\/(\d+)/.exec(url)?.[1] ?? 0)
      appendEvent(store, run.id, root, { type: 'pr.opened', url, number })
      if (values.json)
        printJson(io, 'wholeloop/pr@1', { url, number, draft: !values.ready, existing: false })
      else io.out(`Opened ${values.ready ? 'a' : 'a draft'} pull request: ${url}`)
      return EXIT.ok
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  },
}
