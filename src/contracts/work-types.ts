// The types of work, which a branch, a commit and the published contracts share.

export const WORK_TYPES = [
  'feat',
  'fix',
  'refactor',
  'perf',
  'docs',
  'test',
  'build',
  'ci',
  'chore',
] as const

export type WorkType = (typeof WORK_TYPES)[number]
