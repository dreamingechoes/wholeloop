// What wl prints about its own place in a computer and in a repository.

import { angleSource, checkSource, reviewSource, stepSource } from '../headless.js'
import { recipeProposal, recipeSource } from '../integrations.js'
import { repositoryRule, ruleConflict, unreadRule } from '../rules.js'
import {
  array,
  boolean,
  nil,
  nullable,
  number,
  object,
  oneOf,
  optional,
  string,
  union,
} from '../schema.js'
import { setupReport, setupTrial } from '../setup.js'
import { clientSession, strings } from '../shared.js'
import { tourReport } from '../tour.js'
import { invalidEvent, leftoverWorktree } from './common.js'

const finding = object({ name: string, ok: boolean, detail: string })

export const setupOutputs = {
  'wholeloop/clean@1': object({
    removed: array(object({ kind: oneOf('branch', 'worktree'), name: string })),
    kept: array(
      object({
        reason: string,
        commits: optional(strings),
        kind: oneOf('branch', 'worktree'),
        name: string,
      }),
    ),
  }),
  'wholeloop/clean-folders@1': object({
    folders: strings,
    open: array(object({ slug: string, phase: string })),
    files: strings,
    removed: strings,
  }),
  'wholeloop/setup@2': setupReport,
  'wholeloop/setup-try@1': setupTrial,
  'wholeloop/doctor@1': object({
    host: optional(oneOf('github', 'gitlab')),
    hostSource: optional(oneOf('setting', 'origin', 'default')),
    hostSignedIn: optional(boolean),
    unreadRules: optional(array(unreadRule)),
    policyRestrictions: optional(strings),
    rules: optional(array(repositoryRule)),
    conflicts: optional(array(ruleConflict)),
    recipes: optional(array(recipeProposal)),
    recipeCatalog: optional(array(recipeSource)),
    headless: optional(array(stepSource)),
    headlessReview: optional(reviewSource),
    reviewAngles: optional(array(angleSource)),
    reviewRefuter: optional(checkSource),
    researchCheck: optional(checkSource),
    clientModules: optional(
      array(object({ id: string, source: string, loaded: boolean, findings: array(finding) })),
    ),
    leftoverWorktrees: optional(array(leftoverWorktree)),
    client: optional(
      object({
        installation: array(finding),
        id: string,
        label: string,
        invocation: string,
        guidance: array(object({ file: string, present: boolean })),
        session: nullable(
          object({
            reason: string,
            ignored: array(clientSession),
            client: string,
            id: string,
          }),
        ),
        records: union(
          object({ state: string }),
          object({
            state: string,
            entries: number,
            lastAt: optional(string),
          }),
        ),
        permissions: strings,
      }),
    ),
    session: optional(
      union(
        object({
          ignored: array(object({ variables: strings, client: string, id: string })),
          reason: string,
          client: string,
          id: string,
        }),
        object({
          ignored: array(object({ variables: strings, client: string, id: string })),
          client: nil,
          id: nil,
          reason: string,
        }),
      ),
    ),
    /** Whose a decision made from here is, and the client that stands in the way (#704). */
    decisions: optional(
      object({
        from: oneOf('session', 'terminal', 'client', 'nowhere'),
        program: optional(string),
      }),
    ),
    ok: boolean,
    findings: array(finding),
    invalidEvents: optional(array(invalidEvent)),
  }),
  'wholeloop/install@1': object({
    notes: optional(strings),
    skill: optional(string),
    args: optional(string),
    access: optional(
      object({
        status: oneOf('added', 'already there', 'not changed'),
        file: string,
        folder: string,
        entry: optional(string),
        lines: optional(strings),
      }),
    ),
    ruleFile: optional(string),
    settings: string,
    rule: string,
    status: oneOf('installed', 'updated', 'already installed', 'refused'),
    written: strings,
    removed: optional(strings),
    kept: strings,
    foreign: strings,
    client: string,
    scope: oneOf('user', 'project'),
    dir: string,
  }),
  'wholeloop/repo-moved@1': object({
    from: string,
    to: string,
    runs: number,
    repaired: strings,
    failed: strings,
  }),
  'wholeloop/tour@1': tourReport,
  'wholeloop/uninstall@1': object({
    removed: optional(strings),
    kept: optional(strings),
    access: optional(object({ file: string, status: oneOf('removed', 'kept') })),
    client: string,
    scope: oneOf('user', 'project'),
    dir: string,
    installed: boolean,
  }),
}
