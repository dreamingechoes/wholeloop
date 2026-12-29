// A nonzero exit is an observation. It takes an independent reading of the request to make it evidence.
import { tryCommand } from '../build/reserved.js'
import { inCopy } from '../build/sensitivity-trial.js'
import type { QaCase } from '../contracts/qa.js'
import { object, string } from '../contracts/schema.js'
import { matches } from '../contracts/validate.js'
import { ProjectEnvironmentError } from '../integrations/project-runner.js'
import { withoutSecrets } from '../shared/secrets.js'
import { verdictOf } from './qa-evidence.js'
import { challenge } from './qa-prompt.js'
import { ask, type Reading } from './qa-read.js'

const proposal = object({ command: string, reason: string })
const replacement = (value: unknown) =>
  matches(proposal, value) && value.reason.trim() ? value : null

async function observe(run: Reading, item: QaCase) {
  const { root, record, options, env } = run
  if (!item.command.trim() || item.command.includes('\0')) return
  try {
    const result = await inCopy(
      root,
      record.head,
      'case',
      () => {},
      options,
      async (work, variables) => tryCommand(item.command, work, variables, options),
      'independent',
    )
    if (!('status' in result)) {
      item.outcome = 'environment'
      item.reason = withoutSecrets(result.reason, env)
      return
    }
    item.output = withoutSecrets(result.output, env)
    item.exit = result.exit
    item.reason = withoutSecrets(result.reason ?? '', env)
    if (result.status === 'passed') item.outcome = 'passed'
    else if (result.exit === 125) item.outcome = 'environment'
    else if (
      result.status === 'no answer' ||
      result.exit === null ||
      result.exit === 2 ||
      result.exit >= 126
    ) {
      item.reason ||= 'The command could not run.'
    } else item.outcome = 'failed'
  } catch (error) {
    if (!(error instanceof ProjectEnvironmentError)) throw error
    item.outcome = 'environment'
    item.reason = withoutSecrets(error.message.split('\n')[0] ?? 'Project unavailable.', env)
  }
}

/** Resume between execution and judgment without running a completed command a second time. */
export async function demonstrate(
  run: Reading,
  reader: string,
  part: number,
  command: string,
  reason: string,
) {
  const { record, save } = run
  const name = `${reader}-${part}`
  for (let attempt = 1; attempt <= 2; attempt++) {
    const key = `${name}-${attempt}`
    let item = record.cases[key]
    if (!item) {
      const first = record.cases[`${name}-1`]
      if (attempt === 2 && !first) break
      const given =
        attempt === 1
          ? { command, reason }
          : await ask(
              run,
              `repair-${name}`,
              'test',
              {
                ...challenge(record, first as QaCase),
                reason: record.cases[`${name}-1`]?.reason,
              },
              replacement,
            )
      item = {
        reader,
        part,
        command: given?.command ?? '',
        reason: given?.reason ?? 'No replacement case.',
        outcome: 'invalid',
        output: '',
        exit: null,
      }
      await observe(run, item)
      record.cases[key] = item
      save()
    }
    if (item.outcome === 'failed') {
      const verdict = await ask(run, `judge-${key}`, 'judge', challenge(record, item), verdictOf)
      item.outcome =
        verdict?.scope === 'only'
          ? 'accepted'
          : verdict?.scope === 'invalid'
            ? 'invalid'
            : verdict?.scope === 'extra'
              ? 'rejected'
              : 'unsure'
      item.reason = verdict?.reason ?? 'The second reader did not answer.'
      save()
    }
    if (item.outcome !== 'invalid') break
  }
}
