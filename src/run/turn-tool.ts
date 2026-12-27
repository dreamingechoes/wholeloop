// The one tool of a client that a turn started by wl may use (#525). Its client is asked first, and a
// turn never starts with more than the tool that the person bound.
import type {
  AdapterContext,
  ClientAdapter,
  NamedTool,
  ToolState,
  TurnTool,
} from '../install/adapter.js'
import { patience } from '../shared/clock.js'
import { findOnPath } from '../shared/path-command.js'

/** Long enough for a server that starts with a download, and short for a person who waits. */
const LIMIT_MS = 30_000

/** A binding names a tool as server.tool. */
function namedTool(source: string): NamedTool {
  const [server = '', tool = ''] = source.split('.')
  return { server, tool }
}

/** Why a turn cannot use the tool, and what the person can do. It never repeats the client's words. */
function reason(
  state: Exclude<ToolState['state'], 'ready'>,
  { server, tool }: NamedTool,
  { label }: ClientAdapter,
): string {
  const own = 'its own session can still ask it'
  return {
    missing: `${label} has no server called ${server} for a turn of wl. Add it to the settings of the person, or of the repository, as ${label} explains`,
    elsewhere: `${label} declares ${server} in a place, or with a name, that a turn of wl cannot limit to one tool. Declare it in the settings of the person with a plain name, or leave it: ${own}`,
    'sign-in': `${server} asks somebody to sign in, and nobody can in a turn of wl. Sign in once in ${label}, then try again`,
    failed: `${server} did not start or did not answer in ${label}. Look at its state there, then try again`,
    'no-tool': `${server} answered, and it has no tool called ${tool}. Correct the name with wl config bind`,
  }[state]
}

/**
 * Whether a turn can use this tool and no other, asked to its client now. A problem comes as text,
 * because a research goes on without that source.
 */
export async function reachTool(
  adapter: ClientAdapter,
  source: string,
  context: AdapterContext,
): Promise<{ use: TurnTool; unlisted?: true } | { problem: string }> {
  const tool = namedTool(source)
  const { reach } = adapter.headless
  if (!reach)
    return {
      problem: `wl does not know how to limit a turn of ${adapter.label} to one tool, so it gives it none. Choose another client for this source`,
    }
  if (!findOnPath(adapter.id, context.env))
    return { problem: `${adapter.label} is not on your PATH` }
  const limit = patience(context.env, 'WHOLELOOP_TOOL_MS', LIMIT_MS)
  const result = await reach(tool, context, limit)
  return result.state === 'ready'
    ? { use: result.use, ...(result.unlisted ? { unlisted: true } : {}) }
    : { problem: reason(result.state, tool, adapter) }
}
