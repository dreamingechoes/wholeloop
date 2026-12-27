// The checks that the builder never reads, and what it was told about the ones that failed.
import { checkedTree, isUncommittedBuild, type RunState } from '../run-state.js'
import type { EventOf, Reducers } from './area.js'

type Reserved = NonNullable<RunState['reserved']>

/** The builder reads each rule that failed, and learns a little about it every time. */
export function tellReserved(reserved: Reserved, failed: readonly string[]): void {
  // The change got past all of them, so what comes later is other work.
  if (!failed.length) for (const told of reserved.told ?? []) told.since = 0
  for (const rule of failed) {
    const told = reserved.told?.find((known) => known.rule === rule)
    if (told) {
      told.times += 1
      told.since += 1
    } else reserved.told = [...(reserved.told ?? []), { rule, times: 1, since: 1 }]
  }
}

/** A rule that the person corrected was wrong, so what it sent back was no attempt of the builder. */
export function approveReserved(state: RunState, now: EventOf<'plan.approved'>['reserved']): void {
  const corrected = now?.corrected ?? state.reserved?.told?.map(({ rule }) => rule) ?? []
  const wrong = (rules: readonly string[] | undefined) =>
    Boolean(
      rules?.length && (!now || now.corrected) && rules.every((rule) => corrected.includes(rule)),
    )
  const given = state.history.filter(({ reserved }) => wrong(reserved))
  if (given.length) {
    state.history = state.history.filter((attempt) => !given.includes(attempt))
    const own = given.filter(({ followUp }) => followUp === state.followUp)
    state.attempts = Math.max(0, state.attempts - own.length)
  }
  if (wrong(state.lastCheck?.reserved?.failed)) state.lastCheck = null
  const told = state.reserved?.told?.filter(({ rule }) => !(now?.corrected ?? []).includes(rule))
  const by = state.reserved?.hash === now?.hash ? state.reserved?.by : undefined
  if (now)
    state.reserved = {
      ...{ hash: now.hash, count: now.count },
      ...(told?.length ? { told } : {}),
      ...(by ? { by } : {}),
    }
  else delete state.reserved
}

export const reservedEvents = {
  'reserved.written'(state, event) {
    const { count, left, hash, writer, sameModel, grant, problem, turns } = event
    if (turns) state.reserveCosts = [...(state.reserveCosts ?? []), ...turns]
    if (problem) return
    state.reservedWritten = {
      ...{ at: event.at, count, left, writer },
      ...(sameModel ? { sameModel } : {}),
      ...(grant ? { grant } : {}),
    }
    if (!grant || !hash) return
    state.reserved = { hash, count, by: 'model' }
    // They did not run in a check that came before them.
    if (state.lastCheck?.passed && isUncommittedBuild(state)) state.lastCheck = null
  },
  'reserved.extended'(state) {
    for (const told of state.reserved?.told ?? []) told.since = 0
  },
  'reserved.accepted'(state, event) {
    const last = state.lastCheck
    const attempt = state.history.at(-1)
    if (!last?.reserved || !attempt || !checkedTree(last, event.tree)) return
    last.passed = true
    last.reserved = { ...last.reserved, accepted: event.note }
    attempt.passed = true
  },
} satisfies Partial<Reducers>
