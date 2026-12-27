// A failing command can put its cause after a long diagnostic or on a separate line (#302).

/** A message with the last lines of what the command printed, where its cause usually is. */
export function withFailureOutput(message: string, output: string): string {
  const tail = output.trimEnd().split('\n').slice(-10).join('\n').slice(-1000)
  return tail ? `${message}:\n${tail}` : message
}

/** Lessons cite one line per earlier build so a stack trace does not fill the next plan (#108). */
export function failureSummary(output: string): string | null {
  const lines = output
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !/^(node(\.js)?|bun|deno) v?\d+(\.\d+)*$/i.test(line))
  return (
    [...lines]
      .reverse()
      .find((line) => /error|fail|expected|not found|cannot|can't|unable|assert/i.test(line)) ??
    lines.at(-1) ??
    null
  )
}
