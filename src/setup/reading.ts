// One read of what somebody has just connected (#629). A name that is written wrong or a key of another
// account shows here, and not hours later in a factory that finds nothing to do. It changes nothing.
import { readQueue } from '../factory/queue.js'
import { recipesInUse } from '../integrations/recipes.js'
import { parseErrors } from '../product-errors/parse.js'
import { runCommand } from '../shared/process.js'
import { storeRoot } from '../state/location.js'

const WEEK_MS = 7 * 86_400_000
const LIMIT_MS = 30_000

interface Reading {
  recipe: string
  what: 'tasks' | 'errors'
  /** Null when it could not be read. */
  found: number | null
}

async function countErrors(root: string, env: NodeJS.ProcessEnv, command: string) {
  const now = Date.now()
  const { exitCode, stdout, truncated } = await runCommand(command, {
    cwd: root,
    env: {
      ...env,
      WHOLELOOP_ERRORS_FROM: new Date(now - WEEK_MS).toISOString(),
      WHOLELOOP_ERRORS_TO: new Date(now).toISOString(),
    },
    timeoutMs: LIMIT_MS,
    captureStdout: true,
  })
  const parsed = exitCode === 0 && !truncated ? parseErrors(stdout ?? '') : ''
  return typeof parsed === 'string' ? null : parsed.errors.length
}

/** What each recipe reads. One that lacks a variable is left out, because that is said already. */
export async function readOnce(
  root: string,
  env: NodeJS.ProcessEnv,
  recipes: readonly string[],
): Promise<Reading[]> {
  const readings: Reading[] = []
  for (const { recipe, binding } of recipesInUse(root, storeRoot(env))) {
    const { point, source } = binding
    if (!recipes.includes(recipe)) continue
    if (point === 'tasks.queue')
      readings.push({
        ...{ recipe, what: 'tasks' },
        found: await readQueue(root, env, source).then(
          (tasks) => tasks.filter(({ unread }) => !unread).length,
          () => null,
        ),
      })
    if (point === 'errors.read')
      readings.push({ recipe, what: 'errors', found: await countErrors(root, env, source) })
  }
  return readings
}

/** What that read found. Zero tasks is an answer, and it is not an error. */
export const readingLine = ({ recipe, what, found }: Reading) =>
  found === null
    ? `${recipe} could not read its ${what}. Check its values and its key, then run ${what === 'tasks' ? 'wl factory next' : 'wl doctor --all'}.`
    : `${recipe} works: it reads ${found} ${found === 1 ? what.slice(0, -1) : what}${what === 'errors' ? ' of the last week' : ''}.`
