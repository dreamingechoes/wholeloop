// What wl doctor answers: one object, the short summary or the full list. All three read the same findings.
import type { clientModules } from '../../adapters/registry.js'
import type { hostChoice } from '../hosts/index.js'
import type { ClientAdapter } from '../install/adapter.js'
import { type detectRecipes, proposalLine, recipeSourceLine } from '../integrations/recipes.js'
import { type Place, whereFrom, whoseDecisions } from '../person/place.js'
import { restrictionLines } from '../policy/policy.js'
import { repositoryConflicts, repositoryPreferences, repositoryRules } from '../rules/inventory.js'
import { conflictLine } from '../rules/order.js'
import { unreadGuidance, unreadLines } from '../rules/unread.js'
import type { Io } from '../shared/io.js'
import { printJson } from '../shared/output.js'
import type { InvalidEvent } from '../state/store.js'
import { leftoverLine, type leftoverWorktrees } from '../status/leftover-worktrees.js'
import { VERSION } from '../version.js'
import type { clientStatus } from './client-status.js'
import { type Checked, published, type Ready, shortLines } from './lines.js'
import type { Catalog } from './recipes.js'
import type { Session } from './session.js'
import type { Sources } from './steps.js'

/** Everything that wl doctor found, before it is told. */
export interface Report {
  io: Io
  findings: Checked[]
  selected: ClientAdapter | null
  checkout: string | null
  store: string
  /** Every finding, also the ones that say that there is nothing. */
  all: boolean
  modules: ReturnType<typeof clientModules>
  installed: Ready['clients']
  steps: Ready['steps']
  sources: Sources
  proposals: ReturnType<typeof detectRecipes>['proposals']
  catalog: Catalog
  invalidEvents: InvalidEvent[]
  leftovers: ReturnType<typeof leftoverWorktrees>
  session: Session
  targeted: ReturnType<typeof clientStatus> | null
  codeHost?: {
    host: ReturnType<typeof hostChoice>['id']
    hostSource: ReturnType<typeof hostChoice>['source']
    hostSignedIn: boolean
  }
}

const works = (findings: readonly Checked[]) => findings.every(({ ok }) => ok)

/** The rules of the repository, and what they say that wl does not follow. */
function rulesFor({ checkout, io }: Report) {
  const rules = checkout ? repositoryRules(checkout, io.env) : []
  const conflicts = checkout ? repositoryConflicts(checkout, io.env, rules) : []
  const unread = checkout
    ? unreadGuidance(checkout, rules, repositoryPreferences(checkout, io.env).approvals.value)
    : []
  const policyRestrictions = checkout ? restrictionLines(checkout, io) : []
  return { rules, conflicts, unread, policyRestrictions, place: whereFrom(io) }
}

/** The answer for a script. */
export function reportJson(report: Report) {
  const { io, findings, selected, checkout, modules, sources, proposals, catalog } = report
  const { invalidEvents, leftovers, session, targeted, codeHost } = report
  const { headless, review, research, angles } = sources
  const { rules, conflicts, unread, policyRestrictions, place } = rulesFor(report)
  const ok = works(findings)
  printJson(io, 'wholeloop/doctor@1', {
    ok,
    findings: published(findings),
    ...codeHost,
    ...(checkout ? { rules } : {}),
    ...(conflicts.length ? { conflicts } : {}),
    ...(unread.length ? { unreadRules: unread } : {}),
    ...(policyRestrictions.length ? { policyRestrictions } : {}),
    ...(proposals.length ? { recipes: proposals } : {}),
    recipeCatalog: catalog,
    ...(headless.length ? { headless } : {}),
    ...(review ? { headlessReview: review } : {}),
    ...(angles ? { reviewAngles: angles.angles, reviewRefuter: angles.refuter } : {}),
    ...(research ? { researchCheck: research } : {}),
    ...(modules.length ? { clientModules: modules } : {}),
    ...(invalidEvents.length ? { invalidEvents } : {}),
    ...(session && !selected ? { session } : {}),
    ...(selected
      ? {}
      : {
          decisions: {
            from: place.is,
            ...(place.is === 'client' ? { program: place.program } : {}),
          },
        }),
    ...(targeted
      ? {
          client: {
            ...targeted.client,
            installation: published(findings).filter((finding) =>
              finding.name.startsWith(`${targeted.client.id} `),
            ),
          },
        }
      : {}),
    ...(leftovers.length ? { leftoverWorktrees: leftovers } : {}),
  })
}

/** The answer that fits in a screen. */
export function reportShort(report: Report) {
  const {
    io,
    findings,
    checkout,
    store,
    installed,
    steps,
    proposals,
    catalog,
    leftovers,
    codeHost,
  } = report
  const { rules, conflicts, unread, policyRestrictions, place } = rulesFor(report)
  io.out(
    shortLines(findings, notes({ conflicts, unread, leftovers, policyRestrictions, place }), {
      ...(place.is === 'session' || place.is === 'terminal'
        ? { decisions: whoseDecisions(place) }
        : {}),
      version: VERSION,
      store: tilde(store, io.env),
      clients: installed,
      steps,
      ...(checkout
        ? {
            repository: {
              host: codeHost?.hostSignedIn ? codeHost.host : null,
              rules: rules.length,
            },
          }
        : {}),
      recipes: {
        loaded: catalog.filter((entry) => entry.valid && entry.loaded).length,
        proposed: proposals.length,
      },
    }).join('\n'),
  )
}

/** Every finding, also the ones that are right. */
export function reportFull(report: Report) {
  const { io, findings, selected, checkout, all, proposals, catalog } = report
  const { leftovers, session, targeted, codeHost } = report
  const { rules, conflicts, unread, policyRestrictions, place } = rulesFor(report)
  const ok = works(findings)
  const width = Math.max(...findings.map((finding) => finding.name.length))
  io.out(
    [
      ...findings.map(
        (finding) =>
          `${finding.ok ? (all && finding.absent ? '·' : '✓') : '✗'} ${finding.name.padEnd(width)}  ${finding.detail}`,
      ),
      ...(codeHost
        ? [
            `Code host: ${codeHost.host} (${codeHost.hostSource}), CLI ${codeHost.hostSignedIn ? 'signed in' : 'not signed in'}.`,
          ]
        : []),
      ...(checkout
        ? [
            `Rules: ${rules.length} ${rules.length === 1 ? 'source' : 'sources'} in the repository. Run wl rules to list them.`,
          ]
        : []),
      ...leftovers.map(leftoverLine),
      ...conflicts.map(conflictLine),
      ...unreadLines(unread),
      ...policyRestrictions,
      ...(session && !selected
        ? [
            `Session: ${session.client ? `${session.client} ${session.id}` : 'unknown'} (${session.reason})`,
            ...session.ignored.map(
              ({ client, id, variables }) =>
                `Ignored: ${client} ${id} (${variables.join(', ') || 'session variable'})`,
            ),
          ]
        : []),
      ...(selected ? [] : [`Decisions from here: ${whoseDecisions(place)}`]),
      ...(targeted?.client.permissions.length
        ? ['Permissions', ...targeted.client.permissions]
        : []),
      ...catalog.filter((entry) => entry.valid).map(recipeSourceLine),
      ok
        ? 'Everything is in place.'
        : `Fix the items marked ✗, then run wl doctor${selected ? ` ${selected.id}` : ''} again.`,
      ...proposals.map(proposalLine),
    ].join('\n'),
  )
}

/** The store as the person writes it, so that its line stays short. */
const tilde = (path: string, env: NodeJS.ProcessEnv) =>
  env.HOME && path.startsWith(`${env.HOME}/`) ? `~${path.slice(env.HOME.length)}` : path

/** What the full list says in several lines each, as one line with the command that shows them. */
function notes(found: {
  conflicts: unknown[]
  unread: ReturnType<typeof unreadGuidance>
  leftovers: unknown[]
  policyRestrictions: string[]
  place: Place
}): [string, string][] {
  const several = (amount: number, one: string, more: string) =>
    `${amount} ${amount === 1 ? one : more}`
  const { conflicts, unread, leftovers, policyRestrictions, place } = found
  return [
    ...(place.is === 'client' || place.is === 'nowhere'
      ? [['decisions', whoseDecisions(place)] as [string, string]]
      : []),
    ...(conflicts.length
      ? [
          [
            'rules',
            `${several(conflicts.length, 'rule has', 'rules have')} two sources that disagree. wl rules shows which one wins.`,
          ] as [string, string],
        ]
      : []),
    ...(unread.length
      ? [
          [
            'guidance',
            `${several(unread.length, 'sentence reads', 'sentences read')} like a rule that wl does not follow. wl rules shows ${unread.length === 1 ? 'it' : 'them'}.`,
          ] as [string, string],
        ]
      : []),
    ...(leftovers.length
      ? [
          [
            'worktrees',
            `${several(leftovers.length, 'is', 'are')} left over from earlier builds. wl status shows how to remove ${leftovers.length === 1 ? 'it' : 'them'}.`,
          ] as [string, string],
        ]
      : []),
    ...policyRestrictions.map((line): [string, string] => [
      'policy',
      line.replace(/^Policy: /, ''),
    ]),
  ]
}
