// A grant and its evidence have the same shape in the event log, status and reports.
import { maintenanceGrant } from './maintenance.js'
import {
  array,
  boolean,
  literal,
  nullable,
  number,
  object,
  oneOf,
  optional,
  string,
} from './schema.js'
import { strings, workType } from './shared.js'

export const POLICY_POINTS = ['spec', 'result', 'ready', 'integrate'] as const
export const POLICY_ENDPOINTS = ['planned', 'built', 'draft', 'ready', 'integrated'] as const
export const policyPoint = oneOf(...POLICY_POINTS)
export const allowance = object({ run: number, day: number })
export const policyGrant = object({
  id: string,
  root: string,
  grantedAt: string,
  changedAt: string,
  expiresAt: string,
  revoked: boolean,
  until: oneOf(...POLICY_ENDPOINTS),
  integration: nullable(string),
  points: array(policyPoint),
  kinds: array(workType),
  paths: strings,
  forbid: strings,
  attempts: number,
  maxDiff: number,
  runs: number,
  tokens: allowance,
  seconds: allowance,
  comment: boolean,
  queue: optional(string),
  maintain: optional(array(maintenanceGrant)),
})
export const policyDecision = object({
  id: string,
  point: policyPoint,
  heard: literal('policy'),
  evidence: string,
})
export const policyRecordFields = {
  ...policyDecision.properties,
  at: string,
  replaced: optional(string),
}
export const policyRecord = object(policyRecordFields)
export const policyUsage = object({ runs: number, tokens: nullable(number), seconds: number })
export const policySummaryFields = {
  policy: nullable(policyGrant),
  active: boolean,
  warning: optional(string),
}
export const policySummary = object(policySummaryFields)
export const reviewEvidence = object({
  tree: string,
  findings: strings,
  heard: oneOf('yes', 'no session'),
})
export const trackerItem = object({ id: string, title: string, body: string, url: string })
