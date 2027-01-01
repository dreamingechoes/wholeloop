// A command that reads a variable which nobody set often fails with the words of another program, such as
// curl. The name of the variable is what the person can act on.

/**
 * The variables that a command reads and that have no value here, by their names. One that the
 * command sets itself, or that has a default in it, is not missing.
 */
export function unsetVariables(command: string, env: NodeJS.ProcessEnv): string[] {
  const names = [...command.matchAll(/\$(?:\{([A-Z_][A-Z0-9_]*)\}|([A-Z_][A-Z0-9_]*))/g)].map(
    ([, braced, plain]) => braced ?? plain ?? '',
  )
  return [...new Set(names)].filter(
    (name) => !env[name] && !new RegExp(`(?:^|[\\s;&|(])${name}=`).test(command),
  )
}

/**
 * A sentence that names the variables without a value, to put after the reason of a failed command.
 * It is empty when none is missing, and never has a value.
 */
export function unsetLine(command: string, env: NodeJS.ProcessEnv): string {
  const names = unsetVariables(command, env)
  return names.length
    ? `\nThe command reads ${names.join(' and ')}, which ${names.length === 1 ? 'has' : 'have'} no value here.`
    : ''
}
