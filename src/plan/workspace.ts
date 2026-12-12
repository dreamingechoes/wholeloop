// The working folder in the target repository. It ignores itself through its own .gitignore, so
// specs never appear in git status and no tracked file changes (#6).
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export const WORK_DIR = join('.wholeloop', 'work')

export function workDir(root: string): string {
  const dir = join(root, WORK_DIR)
  if (!existsSync(join(dir, '.gitignore'))) {
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, '.gitignore'), '*\n')
  }
  return dir
}

export const specPath = (root: string, slug: string) => join(root, WORK_DIR, slug, 'spec.md')

/** An initiative's plan sits where a change's spec would, under its own name (#138). */
export const initiativePath = (root: string, slug: string) =>
  join(root, WORK_DIR, slug, 'initiative.md')

/** A researched question's brief, in the folder of its own slug (#254). */
export const briefPath = (root: string, slug: string) => join(root, WORK_DIR, slug, 'brief.md')

/** A framed problem's document, in the folder of its own slug (#242). */
export const problemPath = (root: string, slug: string) => join(root, WORK_DIR, slug, 'problem.md')
