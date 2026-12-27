export const RAW: string
export const SITE: string
export function packedReadme(
  text: string,
  tag: string,
  files: readonly string[],
): { page: string; problems: string[] }
export function pageProblems(page: string): string[]
export function filesOfPage(page: string, tag: string): string[]
export function limitProblems(text: string): string[]
