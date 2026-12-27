export function pack(
  root: string,
  to: string,
  how?: { env?: NodeJS.ProcessEnv; files?: readonly string[] },
): { file: string; tag: string; tagged: boolean }
