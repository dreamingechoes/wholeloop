// What a command of wl on this machine keeps in mind while it works for a turn of an environment (#609).
// The files of that checkout were written there, so nothing in them may start a program here.

/** Names the environment of the turn that this command works for. */
export const ISOLATED = 'WHOLELOOP_ISOLATED'

const NO_PROGRAMS = { 'core.hooksPath': '/dev/null', 'core.fsmonitor': 'false' }

/** Git takes these from its environment, which reaches every command and every push. */
export function withoutPrograms(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const from = Number(env.GIT_CONFIG_COUNT) || 0
  const added = Object.entries(NO_PROGRAMS)
  return {
    GIT_CONFIG_COUNT: String(from + added.length),
    ...Object.fromEntries(
      added.flatMap(([key, value], index) => [
        [`GIT_CONFIG_KEY_${from + index}`, key],
        [`GIT_CONFIG_VALUE_${from + index}`, value],
      ]),
    ),
  }
}

export const forIsolatedTurn = (env: NodeJS.ProcessEnv, location: string): NodeJS.ProcessEnv => ({
  ...env,
  ...withoutPrograms(env),
  [ISOLATED]: location,
})
