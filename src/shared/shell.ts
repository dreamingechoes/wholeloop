// Commands printed for a person to copy are interpreted by their shell, unlike execFile args.

/**
 * One word of a command that a person copies. Their shell reads it, unlike the arguments that `wl`
 * gives to a program.
 */
export const shellWord = (value: string): string =>
  /^[\w./:@%+=,-]+$/.test(value) ? value : `'${value.replaceAll("'", "'\\''")}'`
