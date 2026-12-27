// Tells a code host that does not answer from one that says no (#549). The first is worth trying again
// by itself, and the second needs somebody to look.
const SILENT =
  /could not resolve|unable to access|error connecting to|connection (?:timed out|refused|reset)|network is unreachable|operation timed out|i\/o timeout|TLS handshake|no such host|HTTP 5\d\d|requested URL returned error: 5\d\d/i

const wordsOf = (error: unknown) => String((error as { stderr?: unknown })?.stderr ?? '').trim()

/**
 * Whether an error means that there was no answer. The request can have arrived all the same, so
 * look before repeating one that writes.
 */
export const hostSilent = (error: unknown): boolean =>
  (error as NodeJS.ErrnoException)?.code === 'ETIMEDOUT' || SILENT.test(wordsOf(error))

const HOST_SILENT = 'The code host does not answer'

/** The first words are always the same, because the run is judged by them. */
export const silentHost = (doing: string) => `${HOST_SILENT}, so ${doing}.`
export const NO_SIGN_IN = 'gh is not signed in.'

/** Whether a step of publication failed for a reason that every other pull request would meet. */
export const hostProblem = (text: string) =>
  text.includes(HOST_SILENT) || SILENT.test(text)
    ? { kind: 'service' as const }
    : text.includes(NO_SIGN_IN)
      ? { kind: 'sign-in' as const }
      : undefined
