// An explicit keep can propose flag removal. Tracking key stays stable across retries.

import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { SkillInvoker } from '../cli/skill.js'
import type { flagRemoval } from '../contracts/checkpoints.js'
import type { Value } from '../contracts/schema.js'
import { resolveBindings } from '../integrations/bindings.js'
import { WORK_DIR } from '../plan/workspace.js'
import { runCommand } from '../shared/process.js'
import type { RunState } from '../state/project.js'
import { appendEvent } from '../state/store.js'

export type FlagRemoval = Value<typeof flagRemoval>

type Scope = { root: string; store: string; run: RunState }

export function planAfter(run: RunState, decision: 'iterate' | 'remove', invoke: SkillInvoker) {
  const idea = decision === 'iterate' ? `Iterate on ${run.slug}` : `Remove ${run.slug}`
  return invoke('wl-plan', `--after ${run.slug} ${idea}`)
}

export function rolloutReachedFull(run: RunState): boolean {
  return Boolean(
    run.rollout &&
      !run.rollout.pending &&
      run.rollout.exposure.percent === 100 &&
      run.rollout.steps.some(({ exposure }) => exposure.percent === 100),
  )
}

export async function prepareFlagRemoval(
  scope: Scope,
  env: NodeJS.ProcessEnv,
): Promise<FlagRemoval | undefined> {
  const { root, run, store } = scope
  const flag = run.rollout?.flag
  if (!flag || !rolloutReachedFull(run)) return undefined
  if (run.flagRemoval?.evidence === 'observed') return run.flagRemoval
  const file = join(root, WORK_DIR, run.slug, 'remove-flag.md')
  mkdirSync(dirname(file), { recursive: true })
  if (!existsSync(file))
    writeFileSync(
      file,
      [
        `# Remove ${flag}`,
        '',
        `Follow-up to ${run.slug}. The person decided to keep the released behavior.`,
        '',
        '## Goal',
        `Make the kept behavior permanent and remove the ${flag} check and its configuration.`,
        '',
        '## Acceptance criteria',
        '- The kept behavior passes the same checks after the flag is removed.',
        '- The flag and its obsolete paths are gone.',
        '',
      ].join('\n'),
    )

  const tracker = resolveBindings(root, store).find(({ point }) => point === 'tasks.track')
  const proposal: FlagRemoval = { file, evidence: 'prepared' }
  if (tracker?.channel === 'command') {
    const result = await runCommand(tracker.source, {
      cwd: root,
      env: { ...env, WHOLELOOP_TASK_FILE: file, WHOLELOOP_TASK_KEY: `${run.id}:remove-flag` },
      timeoutMs: 120000,
    })
    if (!result.timedOut && result.exitCode === 0) {
      proposal.evidence = 'observed'
      proposal.detail =
        result.output.trimEnd().split('\n').at(-1)?.slice(0, 1000) ||
        'The tracker command completed.'
    } else proposal.detail = 'The tracker command did not complete. The proposal is ready to retry.'
  } else if (tracker?.channel === 'repository-skill')
    proposal.detail = `Track the proposal with ${tracker.source}.`
  else if (tracker?.channel === 'client-tool')
    proposal.detail = `Track the proposal through ${tracker.source}.`
  else if (tracker?.channel === 'person')
    proposal.detail = `Track the proposal through ${tracker.source}.`
  appendEvent(store, run.id, root, { type: 'learn.flag-removal', followUp: proposal })
  return proposal
}
