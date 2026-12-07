// The one line of a failed command's output that goes into its evidence (#108). The last line is
// often not the one that says what failed: Node.js ends an uncaught error with its version banner,
// so a criterion read "exited 1: Node.js v24.22.0" and the agent had to run it again by hand.

/** Lines that say something failed, wherever the runner puts them. */
const FAILURE = /error|fail|expected|not found|cannot|can't|unable|assert/i

/** Lines a runtime prints about itself, which never explain a failure. */
const BANNER = /^(node(\.js)?|bun|deno) v?\d+(\.\d+)*$/i

/** The line naming what failed, else the last line that is not a banner, else null. */
export function evidenceLine(output: string): string | null {
  const lines = output
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !BANNER.test(line))
  // The target library predates findLast, so the last failure line is found from the end.
  return [...lines].reverse().find((line) => FAILURE.test(line)) ?? lines.at(-1) ?? null
}
