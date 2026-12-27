// The jobs of a watch: which ones can start now, and starting them while there is a place and an allowance.

import type { Policy } from '../policy/policy.js'
import { beforeOwnWork, chooseItems } from './choose.js'
import { cause as causeOf, type Share } from './pass.js'
import { allowance, ending, spentDay } from './watch-limits.js'
import { type Active, type Job, pause, say, type Watch } from './watch-state.js'
import { advance, goesLast, ownWork, take } from './work.js'

function begin(
  watch: Watch,
  job: Job,
  current: Policy,
  { reserved, share }: { reserved: Share; share: Share },
) {
  const { active, working, factory } = watch
  const entry: Active = {
    slug: job.candidate
      ? `${job.candidate.routine ?? job.candidate.signal?.source ?? job.candidate.goal?.slug ?? 'item'} ${job.candidate.item.id}`
      : job.run.slug,
    since: Date.now(),
    reserved,
  }
  active.set(job.key, entry)
  if (job.candidate && !ownWork(job.candidate)) watch.offered.add(job.candidate.item.id)
  say(watch, `${job.candidate ? 'Taking' : 'Resuming'} ${entry.slug}.`)
  const work = job.candidate
    ? take({ ...factory, options: watch.chosen }, job.candidate, current, share, (slug) => {
        entry.slug = slug
      })
    : advance(factory, job.run.slug, { share, answer: job.answer })
  const settle = work
    .catch((error) => {
      watch.notes.push(`${entry.slug}: ${causeOf(error)}`)
    })
    .then(() => {
      active.delete(job.key)
      working.delete(settle)
      watch.settled = true
    })
  working.add(settle)
}

/** Put what can start now after the work that is open and before maintenance. */
export function offer(watch: Watch, current: Policy) {
  const { queue, reading, notes, active, offered, told } = watch
  const { free, left, merges } = chooseItems({ queue, grant: current, reading, notes })
  watch.waits = { left, merges }
  watch.empty = !free.length && !left.length && !active.size && !watch.jobs.length
  for (const item of left)
    if (told.get(item.id) !== item.reason) {
      watch.news.push(item)
      say(watch, `Left ${item.id}: ${item.reason}.${item.next ? ` Next: ${item.next}` : ''}`)
    }
  watch.told = new Map(left.map(({ id, reason }) => [id, reason]))
  const items = free
    .filter(({ item: { id } }) => !offered.has(id) && !active.has(`item ${id}`))
    .map((candidate): Job => ({ key: `item ${candidate.item.id}`, candidate }))
  const others = watch.jobs.filter(({ key }) => !key.startsWith('item '))
  watch.jobs = beforeOwnWork(others, items, ({ candidate }) =>
    Boolean(candidate && goesLast(candidate)),
  )
}

/** Whether what the job needs works now. When it does not, the watch is paused and the job waits. */
async function canBegin(watch: Watch, job: Job, current: Policy, now: number) {
  if (job.candidate) {
    const found = await watch.intake.look(current, now)
    // A queue that is silent is still so while maintenance goes on.
    pause(watch, found.paused ?? (now < watch.silence.queue.until ? watch.paused : undefined), now)
    if (found.paused) {
      watch.jobs = watch.jobs.filter(({ candidate }) => !candidate)
      return false
    }
    watch.chosen = found.options
  } else if (job.run.headless?.stop?.project?.kind === 'base') {
    const found = await watch.intake.base(current, now)
    if (found) {
      pause(watch, found, now)
      watch.jobs.shift()
      return false
    }
  }
  return true
}

/** Give free slots to answered runs first, then to queue items. */
export async function fill(watch: Watch, now: number) {
  while (watch.jobs.length && !watch.closing) {
    watch.closing = ending(watch)
    if (watch.closing) return
    const { current } = watch.authorized()
    const lanes = current.until === 'integrated' ? 1 : Math.min(watch.parallel, current.runs)
    const slots = Math.min(lanes - watch.active.size, watch.jobs.length)
    if (slots < 1) return
    const [job] = watch.jobs
    if (!job) return
    if (!(await canBegin(watch, job, current, now))) continue
    const granted = allowance(watch, job, current, slots, now)
    if (!granted) {
      watch.waiting = spentDay(watch, current, now)
      // Later items need the same allowance. A run counted today may still go on.
      if (!job.run) return
      watch.jobs.shift()
      continue
    }
    watch.jobs.shift()
    begin(watch, job, current, granted)
  }
}
