// An explicit keep can propose flag removal. Tracking key stays stable across retries.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { SkillInvoker } from '../agent/skill.js'
import type { flagRemoval } from '../contracts/checkpoints.js'
import type { Value } from '../contracts/schema.js'
import { type ClientToolBinding, isToolBinding, resolveBindings } from '../integrations/bindings.js'
import { observedToolCall, toolKey } from '../integrations/read-tool.js'
import { preparationLines, skillHandoffFor } from '../integrations/repository-skill.js'
import { filledArguments, selectedToolResult } from '../integrations/tool-value.js'
import { CliError } from '../shared/errors.js'
import { runCommand } from '../shared/process.js'
import type { RunState } from '../state/run-state.js'
import { appendEvent, readRun } from '../state/store.js'
import { workFolder } from '../workspace/paths.js'

type FlagRemoval = Value<typeof flagRemoval>

type Scope = { root: string; store: string; run: RunState }

/** The way to start the change that follows this decision, as this client writes it. */
export function planAfter(run: RunState, decision: 'iterate' | 'remove', invoke: SkillInvoker) {
  const idea = decision === 'iterate' ? `Iterate on ${run.slug}` : `Remove ${run.slug}`
  return invoke('wl-plan', `--after ${run.slug} ${idea}`)
}

/**
 * Whether everybody has the change now. A step that is prepared, or a flag that somebody moved,
 * says no.
 */
export function rolloutReachedFull(run: RunState): boolean {
  return Boolean(
    run.rollout &&
      !run.rollout.pending &&
      !run.rollout.drift &&
      run.rollout.exposure.percent === 100 &&
      run.rollout.steps.at(-1)?.exposure.percent === 100,
  )
}

/**
 * Prepare the task that removes the flag, once everybody has the change. A tracker that fails
 * leaves the file ready and can be tried again. One that was created is not created twice.
 */
export async function prepareFlagRemoval(
  scope: Scope,
  env: NodeJS.ProcessEnv,
  resumeToolOnly = false,
): Promise<FlagRemoval | undefined> {
  const { root, run, store } = scope
  const flag = run.rollout?.flag
  if (!flag || !rolloutReachedFull(run)) return undefined
  if (run.flagRemoval?.evidence === 'observed') return run.flagRemoval
  const tracker = resolveBindings(root, store).find(({ point }) => point === 'tasks.track')
  if (resumeToolOnly && (!run.flagRemoval || !tracker || !isToolBinding(tracker)))
    return run.flagRemoval
  const file = join(workFolder(root, run.slug), 'remove-flag.md')
  mkdirSync(dirname(file), { recursive: true })
  if (!existsSync(file))
    writeFileSync(
      file,
      [
        `# Remove ${flag}`,
        '',
        `Follow-up to ${run.slug}. ${run.learned?.policy ? 'It did what it was for, so the released behavior stays.' : 'The person decided to keep the released behavior.'}`,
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

  let proposal: FlagRemoval = { file, evidence: 'prepared' }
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
  } else if (tracker && isToolBinding(tracker)) {
    proposal = trackThroughClient(scope, env, tracker, file)
  } else if (tracker?.channel === 'repository-skill') {
    const handoff = skillHandoffFor(scope, tracker, env, 'flag-removal')
    proposal.detail = handoff
      ? preparationLines(scope, handoff).join('\n')
      : `Find ${tracker.source} with wl rules before preparing the tracking draft.`
  } else if (tracker?.channel === 'client-tool')
    proposal.detail = `Bind the arguments and result selector for ${tracker.source} to track the proposal.`
  else if (tracker?.channel === 'person')
    proposal.detail = `Track the proposal through ${tracker.source}.`
  appendEvent(store, run.id, root, { type: 'learn.flag-removal', followUp: proposal })
  return proposal
}

function trackThroughClient(
  scope: Scope,
  env: NodeJS.ProcessEnv,
  binding: ClientToolBinding,
  file: string,
): FlagRemoval {
  const taskKey = `${scope.run.id}:remove-flag`
  const args = filledArguments(binding.tool.args, {
    '{task-key}': taskKey,
    '{task-file}': file,
    '{task-body}': readFileSync(file, 'utf8'),
  })
  const task = { ...binding, tool: { ...binding.tool, args } }
  try {
    const call = observedToolCall(
      scope,
      task,
      toolKey(task, taskKey),
      env,
      readRun(scope.store, scope.run.id),
    )
    if (call) {
      const identifier = selectedToolResult(call.result, binding.tool.value)
      const detail =
        typeof identifier === 'string' || typeof identifier === 'number'
          ? String(identifier).trim().split('\n')[0]?.slice(0, 1000) ||
            'The tracking call completed.'
          : 'The tracking call completed.'
      return { file, detail, evidence: 'observed', call: call.call }
    }
    return {
      file,
      evidence: 'prepared',
      detail: `Open a session that keeps native results for ${binding.source} and run wl learn ${scope.run.slug} there.`,
    }
  } catch (error) {
    if (!(error instanceof CliError)) throw error
    return { file, evidence: 'prepared', detail: `${error.message} Next: ${error.next}` }
  }
}
