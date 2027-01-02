// wl plan publish: show the milestone and the issues of an approved PRD, then create what was shown.
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { requireActiveRun } from '../build/context.js'
import { sha256 } from '../install/files.js'
import { requireReply, UNHEARD_LINE } from '../person/heard.js'
import { sliceRuns } from '../plan/initiative.js'
import { bodyHash, parseSpec, type Spec } from '../plan/spec.js'
import { HEADLESS, personPublishes } from '../policy/policy.js'
import { parse } from '../shared/args.js'
import { CliError, EXIT, usageError } from '../shared/errors.js'
import type { Io } from '../shared/io.js'
import { printJson } from '../shared/output.js'
import { requireRoot } from '../shared/root.js'
import { storeRoot } from '../state/location.js'
import type { RunState } from '../state/run-state.js'
import { listRuns, noRunNamed, soundRun } from '../state/runs.js'
import { appendEvent, readRun, readRunFile, takeRepositoryTask } from '../state/store.js'
import { planTemplate } from '../templates/choice.js'
import { initiativePath } from '../workspace/paths.js'
import { fingerprint, isEdited, marked, ownPart, replaced } from './marks.js'
import { type Existing, type Published, type Target, targetOf } from './target.js'
import { localPaths, milestoneText, type PlanText, type Refer, sliceText } from './text.js'

export const PUBLISH_USAGE = 'wl plan publish <initiative> [--create] [--json]'

type Action = 'create' | 'update' | 'keep' | 'leave'
interface Item {
  slice?: string
  title: string
  text: string
  action: Action
  reason?: string
  existing: Existing
  /** It is there, and an interrupted run could not record it. */
  unrecorded: boolean
}

const refuse = (message: string, next: string) => new CliError(message, EXIT.refused, next)

/** The approved text. Edits that wait for an approval would show the team an undecided plan. */
function approvedPlan(store: string, root: string, run: RunState): Spec {
  const approve = `ask the person to approve it, then run wl plan approve ${run.slug}.`
  if (!run.slices) throw refuse(`${run.slug} is not approved yet.`, approve)
  const text = readRunFile(store, run.id, 'initiative.md')
  const spec = text === null ? null : parseSpec(text)
  if (!spec || bodyHash(spec) !== run.specHash)
    throw refuse(`The approved PRD for ${run.slug} could not be read.`, approve)
  const file = initiativePath(root, run.slug)
  if (existsSync(file) && bodyHash(parseSpec(readFileSync(file, 'utf8'))) !== run.specHash)
    throw refuse(`The PRD of ${run.slug} has changes that are not approved.`, approve)
  return spec
}

function initiativeNamed(store: string, root: string, slug: string): RunState {
  const run = soundRun(store, root, slug)
  if (run?.scopeOf)
    throw refuse(
      `${slug} is a scope of ${run.scopeOf.slug}.`,
      `publish the whole plan with wl plan publish ${run.scopeOf.slug}.`,
    )
  const only = 'check the name with wl status. Only an initiative has slices to publish.'
  if (!run)
    throw noRunNamed(slug, {
      what: 'initiative *',
      next: only,
      among: listRuns(store, { repo: root }).filter(({ kind }) => kind === 'initiative'),
    })
  if (run.kind !== 'initiative') throw refuse(`${slug} is not an initiative.`, only)
  requireActiveRun(run)
  return run
}

function planTexts(
  store: string,
  root: string,
  run: RunState,
  spec: Spec,
  target: Target,
  env: NodeJS.ProcessEnv,
) {
  const work = sliceRuns(run, listRuns(store, { repo: root }))
  const slices = work.map(({ slice }) => slice)
  const published = new Set(
    run.publication?.destination === target.name
      ? run.publication.issues.map(({ slice }) => slice)
      : [],
  )
  const texts: PlanText[] = target.milestone ? [milestoneText(spec)] : []
  const template = planTemplate(root, env, 'issue')
  work.forEach(({ slice, run: own }, index) => {
    // An issue for work that is already merged would never be closed.
    if (own?.phase === 'dropped' || (own?.merge && !published.has(slice.slug))) return
    texts.push(sliceText(spec, run.slug, { slices, scopes: run.scopes }, index, template))
  })
  return texts
}

/** What has to happen with one text, given what is there now. */
function itemOf(
  { run, target }: Pick<Context, 'run' | 'target'>,
  plan: PlanText,
  existing: Existing,
  refer: Refer,
  known?: Published,
) {
  const { slice, title } = plan
  const text = plan.text(refer)
  const base = { ...(slice ? { slice } : {}), title, text, existing }
  const there = existing.state === 'there' || existing.state === 'unread'
  const item = (action: Action, reason?: string): Item => ({
    ...base,
    action,
    ...(reason ? { reason } : {}),
    unrecorded: there && !known,
  })
  if (existing.state === 'absent') return item('create')
  if (existing.state === 'gone') return item('leave', 'it is no longer there')
  const written = fingerprint(title, text)
  if (existing.state === 'unread') return item(existing.text === written ? 'keep' : 'update')
  if (!slice || !target.marks) {
    // Without marks nothing tells the text of wl from an addition, so any change is an edit.
    const now = fingerprint(existing.title, existing.body)
    if (now === written) return item('keep')
    return now === known?.text
      ? item('update')
      : item('leave', 'somebody edited its title or its text')
  }
  const own = ownPart(existing.body, run.id, slice)
  if (!own) return item('leave', 'somebody removed the marks around the text that wl wrote')
  if (isEdited(existing.title, own))
    return item('leave', 'somebody edited its title or the text that wl wrote')
  return item(own.fingerprint === written ? 'keep' : 'update')
}

const nameOf = ({ slice }: { slice?: string }) => slice ?? 'the milestone'
const isPending = ({ action, unrecorded }: Item) =>
  action === 'create' || action === 'update' || unrecorded

interface Context {
  root: string
  store: string
  run: RunState
  target: Target
  texts: PlanText[]
}

/** A new issue has no number yet, so the preview names its slice in that place. */
function referTo({ run, target, texts }: Context, found: (slice: string) => Existing): Refer {
  return (slice) => {
    if (!texts.some((text) => text.slice === slice)) return null
    const place = found(slice).place
    if (target.milestone) return `#${place?.number ?? `<${slice}>`}`
    return place?.url ?? run.publication?.issues.find((item) => item.slice === slice)?.url ?? slice
  }
}

const recordedItem = ({ run, target }: Context, slice?: string) => {
  const { publication } = run
  if (publication?.destination !== target.name) return undefined
  return slice ? publication.issues.find((item) => item.slice === slice) : publication.milestone
}

function survey(context: Context): Item[] {
  const existing = new Map(
    context.texts.map(({ slice }) => [slice, context.target.find(slice)] as const),
  )
  const refer = referTo(context, (slice) => existing.get(slice) ?? { state: 'absent' })
  return context.texts.map((plan) =>
    itemOf(
      context,
      plan,
      existing.get(plan.slice) ?? { state: 'absent' },
      refer,
      recordedItem(context, plan.slice),
    ),
  )
}

/** The plan and its destination, without the numbers that appear as the items are created. */
const digestOf = ({ target, texts }: Context) =>
  sha256(
    JSON.stringify([
      target.name,
      target.public ?? null,
      texts.map(({ slice, title, text }) => [slice ?? null, title, text((name) => name)]),
    ]),
  )

/** The whole body to send. An issue keeps what the team wrote around the marks. */
function bodyOf(
  { run, target }: Context,
  slice: string | undefined,
  title: string,
  text: string,
  existing: Existing,
) {
  if (!slice || !target.marks) return text
  const own = existing.state === 'there' ? ownPart(existing.body, run.id, slice) : null
  return own ? replaced(own, run.id, slice, title, text) : marked(run.id, slice, title, text)
}

/** Creates, updates and records the items one by one, so a failure leaves only the rest to do. */
async function publish(
  context: Context,
  items: readonly Item[],
  decision: { heard: 'yes' | 'unknown' | 'no session'; replyAt?: string },
): Promise<Item[]> {
  const { root, store, run, target, texts } = context
  const current = new Map(items.map((item) => [item.slice, item.existing] as const))
  const refer = referTo(context, (slice) => current.get(slice) ?? { state: 'absent' })
  const done: Item[] = []
  let changed = 0
  for (const [index, plan] of texts.entries()) {
    const before = items[index] as Item
    // Its text can name an issue that did not exist a moment ago.
    const item = itemOf(context, plan, before.existing, refer, recordedItem(context, plan.slice))
    const { slice, title, text, existing } = item
    let place = existing.place
    try {
      const body = bodyOf(context, slice, title, text, existing)
      if (item.action === 'create') place = await target.create(slice, { title, body })
      else if (item.action === 'update' && place)
        place = await target.update(slice, { title, body }, place)
    } catch (error) {
      if (!(error instanceof CliError)) throw error
      const left = items.slice(index).filter(isPending).length
      throw refuse(
        `${error.message}\nPublished ${changed} of ${changed + left}, and they are recorded.`,
        error.next,
      )
    }
    if (place && (item.action === 'create' || item.action === 'update' || item.unrecorded)) {
      appendEvent(store, run.id, root, {
        type: 'plan.published',
        destination: target.name,
        item: {
          ...(slice ? { slice } : {}),
          title,
          text: fingerprint(title, text),
          ...place,
        },
        ...decision,
      })
      changed++
    }
    current.set(slice, { ...existing, ...(place ? { place } : {}) })
    done.push({ ...item, existing: current.get(slice) as Existing })
  }
  return done
}

/** Published slices that left the plan, or whose work the person dropped. */
const droppedOf = ({ run, target, texts }: Context) =>
  run.publication?.destination === target.name
    ? run.publication.issues.flatMap(({ slice, title, url }) =>
        slice && !texts.some((text) => text.slice === slice)
          ? [{ slice, title, ...(url ? { url } : {}) }]
          : [],
      )
    : []

const placeName = ({ destination: { channel, url, source } }: Target) =>
  channel === 'host'
    ? url
    : channel === 'command'
      ? `the tasks.track command: ${source}`
      : `files for ${source}`

const DID: Record<Action, string> = {
  create: 'Created',
  update: 'Updated',
  keep: 'Unchanged',
  leave: 'Left alone',
}

function lines(context: Context, items: readonly Item[], published: boolean, paths: Paths) {
  const { target } = context
  const linkOf = ({ existing: { place } }: Item) => place?.url ?? place?.file
  const list = (title: string, entries: string[]) =>
    entries.length ? [title, ...entries.map((entry) => `- ${entry}`)] : []
  const notes = [
    ...list(
      'Paths of this computer in the text. The team cannot open them:',
      paths.map((entry) => `${nameOf(entry)}: ${entry.path}`),
    ),
    ...list(
      'Left alone:',
      items
        .filter(({ action }) => action === 'leave')
        .map((item) => `${nameOf(item)}: ${item.reason}. ${linkOf(item) ?? ''}`.trimEnd()),
    ),
    ...list(
      'No longer in the plan. Close them if nobody will do them:',
      droppedOf(context).map(({ slice, url }) => (url ? `${slice}: ${url}` : slice)),
    ),
  ]
  if (published) {
    const prepared = items.some(({ existing: { place } }) => place?.evidence === 'prepared')
    return [
      prepared
        ? `Prepared the text for ${target.destination.source}. Nothing was created there.`
        : `Published at ${placeName(target)}`,
      ...items
        .filter(({ action }) => action !== 'leave')
        .map(
          (item) =>
            `${prepared && item.action === 'create' ? 'Written' : DID[item.action]} ${nameOf(item)}: ${linkOf(item) ?? item.title}`,
        ),
      ...notes,
    ]
  }
  const pending = items.filter(isPending)
  return [
    ...(target.public ? ['The project is public: anyone can read what this publishes.'] : []),
    `To publish at ${placeName(target)}`,
    ...(pending.length ? [] : ['Everything is already there.']),
    ...notes,
    ...pending.flatMap(({ slice, title, text, action, unrecorded }) => [
      '',
      `=== ${slice ? `Issue of ${slice}` : 'Milestone'} (${unrecorded && action !== 'update' ? 'already there, to record' : action}): ${title}`,
      '',
      text,
    ]),
    ...(target.milestone && pending.some(({ text }) => text.includes('- #<'))
      ? ['', 'Each #<slice> becomes the number of that issue.']
      : []),
    '',
  ]
}

type Paths = { slice?: string; path: string }[]

/**
 * Publish only the text that the person saw and said yes to. Doing it again creates only what is
 * missing.
 */
export async function publishPlan(args: string[], io: Io): Promise<number> {
  const { values, positionals } = parse(
    args,
    { create: { type: 'boolean' }, json: { type: 'boolean' }, by: { type: 'string' } },
    PUBLISH_USAGE,
    true,
  )
  const [slug, ...extra] = positionals
  if (io.env[HEADLESS] || values.by !== undefined) personPublishes()
  if (!slug || extra.length) throw usageError('Name one initiative.', PUBLISH_USAGE)
  const root = requireRoot(io.cwd)
  const store = storeRoot(io.env)
  // Two sessions that publish at once would both find the same issues missing.
  const release = values.create
    ? takeRepositoryTask(store, root, `publish ${initiativeNamed(store, root, slug).id}`)
    : () => {}
  if (!release)
    throw refuse(
      `Another command is publishing ${slug}.`,
      `wait until it ends, then run wl plan publish ${slug}.`,
    )
  try {
    const run = initiativeNamed(store, root, slug)
    const spec = approvedPlan(store, root, run)
    const { title, text } = milestoneText(spec)
    const target = targetOf(
      { root, store, run, milestone: { title, body: text(() => null) } },
      io.env,
    )
    const context = {
      root,
      store,
      run,
      target,
      texts: planTexts(store, root, run, spec, target, io.env),
    }
    const items = survey(context)
    const pending = items.some(isPending)
    const digest = digestOf(context)
    const history = readRun(store, run.id)
    const shown = history.filter((event) => event.type === 'plan.publication-shown').at(-1)
    const home = io.env.HOME || homedir()
    const paths: Paths = items.filter(isPending).flatMap(({ slice, title, text }) =>
      localPaths(`${title}\n${text}`, [root, home]).map((path) => ({
        ...(slice ? { slice } : {}),
        path,
      })),
    )
    const print = (now: readonly Item[], published: boolean, next: string, refused?: string) => {
      if (values.json)
        printJson(io, 'wholeloop/plan-publish@1', {
          run: run.id,
          slug,
          published,
          ...(refused ? { refused } : {}),
          destination: target.destination,
          ...(target.public === undefined ? {} : { public: target.public }),
          items: now.map(({ existing: { place }, unrecorded: _, ...item }) => ({
            ...item,
            ...(place?.number ? { number: place.number } : {}),
            ...(place?.url ? { url: place.url } : {}),
            ...(place?.file ? { file: place.file } : {}),
          })),
          dropped: droppedOf(context),
          paths,
          next,
        })
      else
        io.out(
          [
            ...(refused ? [refused, ''] : []),
            ...lines(context, now, published, paths),
            `Next: ${next}`,
          ].join('\n'),
        )
    }
    if (!pending) {
      print(items, false, 'wl next')
      return EXIT.ok
    }
    const changed = shown?.type !== 'plan.publication-shown' || shown.digest !== digest
    if (!values.create || changed) {
      appendEvent(store, run.id, root, { type: 'plan.publication-shown', digest })
      print(
        items,
        false,
        `show this to the person and ask whether to publish it. When they agree, run wl plan publish ${slug} --create.`,
        values.create
          ? shown
            ? 'Nothing was published: the plan or its destination changed since it was shown.'
            : 'Nothing was published: the person has not seen the text yet.'
          : undefined,
      )
      return values.create ? EXIT.refused : EXIT.ok
    }
    const { heard, reply } = requireReply(history, root, io)
    const done = await publish(context, items, {
      heard,
      ...(reply ? { replyAt: reply.at } : {}),
    })
    print(done, true, 'wl next')
    if (heard === 'unknown' && !values.json) io.out(UNHEARD_LINE)
    return EXIT.ok
  } finally {
    release()
  }
}
