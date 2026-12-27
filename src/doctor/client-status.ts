// The targeted doctor's session check uses the same adapter reader as cost without recording a run.
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import type { resolveSession } from '../agent/session.js'
import { researchBudget } from '../check/chosen.js'
import { readConfig } from '../check/config.js'
import type { AdapterContext, ClientAdapter, SessionEntry } from '../install/adapter.js'
import { SKILLS } from '../install/skills.js'
import { planPrompt } from '../run/turn-prompt.js'
import { count } from '../shared/count.js'

// A broken config is wl check's to report; the budget falls back to its default here.
function readRoot(root: string | null) {
  try {
    return root ? readConfig(root) : null
  } catch {
    return null
  }
}

/**
 * Everything that `wl` knows about one client here. A session that cannot be read is a finding, and
 * not an error.
 */
export function clientStatus(
  adapter: ClientAdapter,
  context: AdapterContext,
  detected: ReturnType<typeof resolveSession>,
) {
  const session = detected?.client === adapter.id ? detected : null
  const invocation = adapter.invoke('wl-plan', 'Trim repeated spaces')
  const guidance = [
    ...new Set([...(adapter.guidanceOverrides ?? []), 'AGENTS.md', ...adapter.guidanceFiles]),
  ].map((file) => ({
    file,
    present: Boolean(context.root && existsSync(join(context.root, file))),
  }))
  let entries: SessionEntry[] | null = null
  if (session?.id && adapter.readSession) {
    try {
      entries = adapter.readSession(session.id, context)
    } catch {
      // An unreadable record should give the same finding as a missing record.
    }
  }
  const records = !adapter.readSession
    ? { state: 'unsupported' }
    : !session
      ? { state: 'no-session' }
      : entries?.length
        ? { state: 'readable', entries: entries.length, lastAt: entries.at(-1)?.at }
        : adapter.canReadStore?.(context)
          ? { state: 'not-yet' }
          : { state: 'unreadable' }
  const skillDirs = [
    adapter.skillsDir('user', context),
    ...(context.root ? [adapter.skillsDir('project', context)] : []),
    ...(adapter.extraSkillDirs?.(context) ?? []),
  ]
  const stray = [...new Set(skillDirs)].flatMap((dir) => {
    if (!existsSync(dir)) return []
    return readdirSync(dir)
      .filter(
        (name) =>
          name.startsWith('wl-') &&
          !Object.hasOwn(SKILLS, name) &&
          existsSync(join(dir, name, 'SKILL.md')),
      )
      .map((name) => ({
        name: 'stray skill',
        ok: false,
        detail: `${join(dir, name)}: move this folder aside, then run wl doctor ${adapter.id} again.`,
      }))
  })
  const prompt = planPrompt(adapter, 'trim-task-titles', true, true, '')
  const skill = SKILLS['wl-plan']?.['SKILL.md'] ?? ''
  const findings = [
    ...stray,
    {
      name: 'plan turn prompt',
      ok: true,
      detail: `${Buffer.byteLength(prompt)} bytes for a sample queued plan prompt; ${Buffer.byteLength(skill)} bytes for its skill. Client instructions, reference files and model tokenization vary.`,
    },
    { name: 'invocation', ok: true, detail: invocation },
    {
      name: 'client tool results',
      ok: true,
      detail:
        adapter.toolResultNote ??
        'The client does not keep readable tool results. The person supplies those values.',
    },
    {
      name: 'guidance',
      ok: true,
      detail: guidance
        .map(({ file, present }) => `${file} (${present ? 'present' : 'absent'})`)
        .join(', '),
    },
    {
      name: 'session',
      ok: true,
      detail: session
        ? `${session.id} (${session.reason})`
        : `No ${adapter.label} session detected; the rest of the report still applies.`,
    },
    {
      name: 'session records',
      ok: records.state !== 'unreadable',
      detail:
        records.state === 'readable'
          ? `${records.entries} entries, last at ${records.lastAt}.`
          : records.state === 'unsupported'
            ? 'The client keeps no readable local record. Cost will show these steps as unknown.'
            : records.state === 'not-yet'
              ? `No records written for this session yet: ${adapter.label} writes them as its turns complete. Run this again later in the session to check them.`
              : records.state === 'unreadable'
                ? 'Cannot read this session. Check the client’s record location and that session logging is enabled.'
                : 'Run this command inside the client to check its session records.',
    },
    // A research budget is measured from these records (#254): without them it cannot be kept.
    {
      name: 'research budget',
      ok: true,
      detail: adapter.readSession
        ? `${count(researchBudget(readRoot(context.root)))} output tokens, measured from the session records.`
        : 'Cannot be checked: the client keeps no readable local record, so research keeps to a fixed number of rounds.',
    },
    ...(adapter.doctorFindings?.(context) ?? []),
  ]
  return {
    client: {
      id: adapter.id,
      label: adapter.label,
      invocation,
      guidance,
      session,
      records,
      permissions: adapter.installNotes ?? [],
    },
    findings,
  }
}
