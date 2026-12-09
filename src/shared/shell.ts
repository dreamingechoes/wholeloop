// Commands printed for a person to copy are interpreted by their shell, unlike execFile args.
export const shellWord = (value: string): string =>
  /^[\w./:@%+=,-]+$/.test(value) ? value : `'${value.replaceAll("'", "'\\''")}'`
