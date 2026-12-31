// What the commands about settings, guides, rules, templates and recipes print.
import { guideList } from '../guides.js'
import { angleSource, checkSource, recordedPhase, reviewSource, stepSource } from '../headless.js'
import { integrationBinding, recipeProposal, recipeSource } from '../integrations.js'
import { metricBinding } from '../metrics.js'
import { preparation, repositoryRule, ruleConflict, skillHandoff, unreadRule } from '../rules.js'
import {
  array,
  literal,
  nullable,
  number,
  object,
  oneOf,
  optional,
  string,
  union,
} from '../schema.js'
import { strings } from '../shared.js'
import { check, run } from './common.js'

export const settingsOutputs = {
  'wholeloop/flow@1': object({
    flow: string,
    slug: optional(string),
    sourceFile: optional(string),
    history: optional(array(recordedPhase)),
    phases: array(
      object({
        name: string,
        readers: array(string),
        sameModel: optional(literal(true)),
        parallel: number,
        back: string,
        setting: string,
        source: string,
        sourceFile: optional(string),
        value: union(string, number),
      }),
    ),
  }),
  'wholeloop/config@1': union(
    object({
      file: string,
      settings: array(
        object({
          key: string,
          value: union(string, number),
          source: oneOf('default', 'file'),
          flow: optional(literal(true)),
          sourceFile: optional(string),
        }),
      ),
      checks: array(check),
      setup: nullable(object({ command: string, source: string })),
      bindings: optional(array(metricBinding)),
      integrations: optional(array(integrationBinding)),
      unbound: optional(strings),
      headless: optional(array(stepSource)),
      headlessReview: optional(reviewSource),
      reviewAngles: optional(array(angleSource)),
      reviewRefuter: optional(checkSource),
      researchCheck: optional(checkSource),
    }),
    object({ file: string, checks: array(check) }),
  ),
  'wholeloop/config-apply@1': object({
    recipe: string,
    scope: oneOf('repository', 'user'),
    added: array(integrationBinding),
    kept: array(integrationBinding),
  }),
  'wholeloop/config-detect@1': object({
    mcp: array(object({ client: string, server: string })),
    cli: strings,
    dependencies: array(object({ file: string, name: string })),
    proposals: array(recipeProposal),
    recipeCatalog: optional(array(recipeSource)),
    testPaths: optional(strings),
    appStart: optional(string),
    templates: optional(
      array(object({ document: oneOf('spec', 'prd'), file: string, problem: optional(string) })),
    ),
  }),
  'wholeloop/guides@1': guideList,
  'wholeloop/prepare@1': object({ ...run, handoff: skillHandoff, prepared: optional(preparation) }),
  'wholeloop/rules@1': object({
    unreadRules: optional(array(unreadRule)),
    policyRestrictions: optional(strings),
    rules: array(repositoryRule),
    conflicts: optional(array(ruleConflict)),
  }),
  // The version 2 of the other names its documents one by one, and whoever reads it knows only those.
  'wholeloop/signal-template@1': object({
    source: oneOf('shared', 'repository', 'project', 'user', 'built-in'),
    file: optional(string),
    text: string,
  }),
  'wholeloop/template@2': object({
    document: oneOf('spec', 'prd', 'pull-request', 'issue'),
    source: oneOf('shared', 'repository', 'project', 'user', 'built-in'),
    file: optional(string),
    text: string,
  }),
}
