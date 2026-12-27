// The parts of a build's change that go beyond what its spec describes (#39): prompts for the
// person's attention before approving, never reasons to refuse. Pure: the caller reads git.
import { basename, dirname } from 'node:path'
import { DEFAULT_TEST_PATHS } from '../check/settings/checks.js'
import { matchesTestPath } from '../check/test-paths.js'
import type { FileChange } from './changes.js'

export interface Attention {
  path: string
  reason: string
}

const LOCKFILES = new Set([
  'package-lock.json',
  'npm-shrinkwrap.json',
  'pnpm-lock.yaml',
  'yarn.lock',
  'bun.lock',
  'bun.lockb',
  'Cargo.lock',
  'Gemfile.lock',
  'poetry.lock',
  'uv.lock',
  'composer.lock',
  'go.sum',
])
const MANIFESTS = new Set([
  'Cargo.toml',
  'go.mod',
  'pyproject.toml',
  'Gemfile',
  'composer.json',
  'requirements.txt',
])
const CONFIG = [
  /^\.github\//,
  /^\.gitlab-ci\.ya?ml$/,
  /^\.circleci\//,
  /^\.husky\//,
  /(^|\/)Jenkinsfile$/,
  /^\.wholeloop\/conventions\//,
  /(^|\/)(\.?[Jj]ustfile|[Tt]askfile\.ya?ml)$/,
  /(^|\/)(Dockerfile|docker-compose[\w.-]*\.ya?ml|compose\.ya?ml|Makefile)$/,
  /(^|\/)tsconfig[\w.-]*\.json$/,
  /(^|\/)\.?(eslint|prettier|biome|babel|jest|vitest|vite|webpack|rollup|esbuild|tsup|lint-staged|commitlint)[\w.-]*\.(c?js|mjs|ts|cts|mts|json|jsonc|ya?ml)$/,
  /(^|\/)\.(eslintrc|prettierrc|babelrc|npmrc|nvmrc|node-version|tool-versions|editorconfig)[\w.]*$/,
]
const TEST = DEFAULT_TEST_PATHS.split(',')

/**
 * What deserves a closer look in a build's change, one reason per file. `dependenciesChanged`
 * says whether a package.json changed its dependency fields, which needs both versions of the
 * file and so is read by the caller.
 */
export function worthALook(
  files: readonly FileChange[],
  specText: string,
  dependenciesChanged: (path: string) => boolean,
  contentOf: (path: string) => string | null = () => null,
): Attention[] {
  const mentioned = (path: string) => specText.includes(path) || specText.includes(basename(path))
  // A file "next to" one the spec names shares its folder: a stylesheet beside a component, a
  // helper beside the module it serves.
  const nearby = new Set(
    files.filter((file) => mentioned(file.path)).map((file) => dirname(file.path)),
  )
  const paths = [...specText.matchAll(/[\w.@-]+(?:\/[\w.@-]+)+/g)].map((match) => match[0])
  for (const path of paths) nearby.add(dirname(path))
  // A spec that names no file gives nothing to compare against, and flagging every file of the
  // change would only be noise.
  const namesFiles = paths.length > 0 || files.some((file) => mentioned(file.path))
  // Below a folder the spec names counts as next to it: a helper in lib/utils beside lib/mdx.ts.
  const isNearby = (dir: string) =>
    [...nearby].some((near) => dir === near || (near !== '.' && dir.startsWith(`${near}/`)))
  // A file a mentioned file imports is part of what the spec asked for, such as a new helper the
  // spec's files now share (#71). Import lines are enough to tell.
  const sources = files
    .filter((file) => file.status !== 'D' && mentioned(file.path))
    .map((file) => contentOf(file.path) ?? '')
  const imported = (path: string) => {
    const module = basename(path)
      .replace(/\.[^.]+$/, '')
      .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const line = new RegExp(
      `(?:from|require\\(|import)\\s*\\(?\\s*['"][^'"]*/${module}(?:\\.[\\w]+)?['"]`,
    )
    return sources.some((source) => line.test(source))
  }
  const items: Attention[] = []
  for (const { path, status } of files) {
    const name = basename(path)
    const reason =
      status === 'D'
        ? 'deleted'
        : LOCKFILES.has(name)
          ? 'a lockfile changed'
          : MANIFESTS.has(name) || (name === 'package.json' && dependenciesChanged(path))
            ? 'dependencies changed'
            : CONFIG.some((pattern) => pattern.test(path))
              ? 'CI, build or tooling configuration changed'
              : namesFiles &&
                  !mentioned(path) &&
                  !isNearby(dirname(path)) &&
                  !imported(path) &&
                  !matchesTestPath(path, TEST)
                ? 'not mentioned in the spec'
                : null
    if (reason) items.push({ path, reason })
  }
  return items
}

const DEPENDENCY_FIELDS = [
  'dependencies',
  'devDependencies',
  'peerDependencies',
  'optionalDependencies',
  'bundledDependencies',
  'overrides',
  'resolutions',
] as const

/** Whether two versions of a package.json differ in what they install. */
export function packageDependenciesDiffer(before: string | null, after: string | null): boolean {
  const fields = (text: string | null) => {
    try {
      const json = text ? (JSON.parse(text) as Record<string, unknown>) : {}
      return JSON.stringify(DEPENDENCY_FIELDS.map((field) => json[field] ?? null))
    } catch {
      // Unreadable JSON is a change worth a look in itself.
      return `unreadable:${text}`
    }
  }
  return fields(before) !== fields(after)
}

/** The parts of a build that deserve a closer look, for a terminal. Nothing when there are none. */
export function formatAttention(items: readonly Attention[]): string[] {
  if (!items.length) return []
  return ['Worth a look:', ...items.map((item) => `  ${item.path}: ${item.reason}`)]
}
