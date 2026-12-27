// wl next: what to do now in this repository, and the command for it.
import { detectSession } from '../agent/session.js'
import { setupPrompt, skillInvoker } from '../agent/skill.js'
import { chainOn } from '../check/chosen.js'
import { englishList } from '../install/client.js'
import { blockers } from '../setup/look.js'
import { parse } from '../shared/args.js'
import type { Command } from '../shared/command.js'
import { EXIT } from '../shared/errors.js'
import { printJson } from '../shared/output.js'
import { requireRoot } from '../shared/root.js'
import { storeRoot } from '../state/location.js'
import { followNow, formatNext, type Next, type NextAction, nextForRepository } from './next.js'
import { viewHint } from './view-hint.js'

const USAGE = 'wl next [--json]'

/** The wholeloop/next@1 object: the first action without its internal fields. */
export function nextPayload(next: Next, chain: boolean) {
  const { ready: _ready, initiative: _initiative, scoped: _scoped, ...action } = next.action
  const listed = ({ slug, command, skill, args }: NextAction) => ({
    slug,
    command,
    ...(skill ? { skill, args } : {}),
  })
  return {
    ...action,
    more: next.more,
    followNow: followNow(next, chain),
    // Added only when there are some, so the object stays as it was for everything else.
    ...(next.also.length ? { also: next.also.map(listed) } : {}),
    ...(next.elsewhere.length ? { elsewhere: next.elsewhere.map(listed) } : {}),
  }
}

export const nextCommand: Command = {
  summary: 'Say what to do next in this repository, and the command for it',
  forms: [
    {
      usage: USAGE,
      schemas: ['next@1'],
      does: 'Say the most urgent thing to do in this repository, with the command for it.',
      example: 'wl next',
    },
  ],
  async run(args, io) {
    const { values } = parse(args, { json: { type: 'boolean' } }, USAGE)
    const root = requireRoot(io.cwd)
    const store = storeRoot(io.env)
    const next = nextForRepository(store, root, io.env, true)
    const chain = chainOn(root)
    if (values.json) printJson(io, 'wholeloop/next@1', nextPayload(next, chain))
    else {
      io.out(formatNext(next, chain))
      // An agent that goes on in this turn would not tell the person.
      const hint = followNow(next, chain)
        ? null
        : viewHint(store, io.env, skillInvoker(io.env, root))
      if (hint) io.out(hint)
      // With work under way it would only repeat what each step says when it needs it.
      // A session already has its client, and only a turn that wl starts needs it on the PATH.
      const missing = (next.action.kind === 'idea' ? blockers(root, io, true) : []).filter(
        ({ name }) => name !== 'Client' || !detectSession(io.env),
      )
      if (missing.length)
        io.out(
          `This repository is not ready yet: ${englishList(missing.map(({ name }) => name.toLowerCase()))}. ${setupPrompt(io.env, root)} says how to solve it.`,
        )
    }
    return EXIT.ok
  },
}
