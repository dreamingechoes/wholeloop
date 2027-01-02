// The three views of the page: the work, whether each change helped, and what the factory did.
import { detail, pips } from './detail.js'
import { type Child, command, h, prose, svg, wide } from './dom.js'
import { goalChart } from './goal.js'
import {
  ago,
  duration,
  type Factory,
  FILTERS,
  factoryHeading,
  found,
  GROUPS,
  heading,
  type Looking,
  type Metric,
  mainMetric,
  metricName,
  moment,
  needsYou,
  type PageData,
  type Result,
  resultsHeading,
  scale,
  shown,
  tokensText,
  VERDICTS,
  valueText,
  type Work,
} from './model.js'

const row = (item: Work, chosen: string, readAt: string) =>
  h(
    'button',
    {
      class: `item${needsYou(item) ? ' need' : ''}`,
      'data-item': item.run,
      'aria-current': item.run === chosen ? 'true' : 'false',
    },
    h('span', { class: 't' }, h('span', {}, item.title)),
    h('span', { class: 'says' }, item.says),
    h(
      'span',
      { class: 'row' },
      h('span', {}, `${item.project}, ${ago(item.since, Date.parse(readAt))} ago`),
      pips(item),
    ),
  )

/** The list with the work that is open beside it. */
export function workView(
  data: PageData,
  looking: Looking,
  { chosen, open }: { chosen: string; open: boolean },
) {
  const items = shown(data.work, looking)
  const { filter } = looking
  const titled = !filter || filter === 'needs'
  const empty = () => {
    if (!data.work.length)
      return h(
        'p',
        { class: 'empty' },
        'No work is recorded yet. Start some with wl plan or wl setup.',
      )
    return h(
      'p',
      { class: 'empty' },
      looking.search ? 'Nothing matches. ' : 'Nothing here for this filter. ',
      h('button', { class: 'link', 'data-all': true }, 'Show all'),
    )
  }
  return h(
    'div',
    { class: `work${open ? ' open' : ''}` },
    h(
      'div',
      { class: 'list' },
      h('h1', {}, heading(items, looking)),
      h(
        'div',
        { class: 'filter', role: 'group', 'aria-label': 'Show' },
        FILTERS.map(({ key, label, of }) =>
          h(
            'button',
            { 'data-filter': key, 'aria-pressed': key === filter ? 'true' : 'false' },
            label,
            h('span', {}, found(data.work, looking).filter(of).length),
          ),
        ),
      ),
      items.length
        ? GROUPS.map(([group, label]) => {
            const own = items.filter((item) => item.group === group)
            return (
              own.length > 0 &&
              h(
                'section',
                {},
                titled && h('h2', {}, label),
                own.map((item) => row(item, chosen, data.readAt)),
              )
            )
          })
        : empty(),
    ),
    h(
      'article',
      { class: 'detail', tabindex: -1 },
      detail(
        items.find(({ run }) => run === chosen),
        data,
      ),
    ),
  )
}

const WIDTH = 360
/** From the number before to the number after, with the target as a vertical line. */
function drawing(metric: Metric, helped: Result['helped']): Child {
  const { before, after, unit, line, target } = metric
  const text = `${metricName(metric)}: ${valueText(before, unit)} before, ${valueText(after, unit)} after, target ${target}`
  if (before === null && after === null)
    return h('span', { class: 'small muted' }, metricName(metric), h('br'), `Target: ${target}`)
  const x = scale(metric, WIDTH)
  const colour = helped === 'yes' ? 'var(--good)' : helped === 'no' ? 'var(--fail)' : 'var(--muted)'
  const label = (value: number, strong: boolean) => {
    // The text of a number near an edge would be cut.
    const at = x(value)
    const anchor = at < 24 ? 'start' : at > WIDTH - 24 ? 'end' : 'middle'
    return svg(
      'text',
      { x: at, y: 40, 'text-anchor': anchor, class: strong ? 'strong' : '' },
      valueText(value, unit),
    )
  }
  const apart = before === null || after === null || Math.abs(x(before) - x(after)) > 56
  return [
    h('span', { class: 'small muted' }, metricName(metric)),
    svg(
      'svg',
      { viewBox: `-8 0 ${WIDTH + 16} 44`, width: '100%', role: 'img', 'aria-label': text },
      svg('line', { x1: 0, x2: WIDTH, y1: 13, y2: 13, stroke: 'var(--line)', 'stroke-width': 3 }),
      before !== null &&
        after !== null &&
        svg('line', {
          x1: x(before),
          x2: x(after),
          y1: 13,
          y2: 13,
          stroke: colour,
          'stroke-width': 5,
        }),
      before !== null &&
        svg('circle', {
          cx: x(before),
          cy: 13,
          r: 5,
          fill: 'var(--ground)',
          stroke: colour,
          'stroke-width': 2,
        }),
      after !== null && svg('circle', { cx: x(after), cy: 13, r: 6.5, fill: colour }),
      line &&
        svg('line', {
          x1: x(line.value),
          x2: x(line.value),
          y1: 2,
          y2: 24,
          stroke: 'var(--ink)',
          'stroke-width': 2,
        }),
      before !== null && apart && label(before, false),
      after !== null && label(after, true),
    ),
  ]
}

const DECISIONS: Record<string, string> = {
  keep: 'You kept it',
  iterate: 'You asked for more',
  remove: 'You took it out',
}

/** What each change moved, and below it how far each goal is. */
export function resultsView({ work, results, goals = [] }: PageData, { project }: Looking) {
  const own = results.filter((result) => !project || result.project === project)
  const reached = goals.filter((goal) => !project || goal.project === project)
  return h(
    'div',
    { class: 'page' },
    h('h1', {}, resultsHeading(own)),
    h(
      'p',
      { class: 'lead' },
      own.length
        ? 'What each change was meant to move, and what it moved after people used it. The vertical line is its target.'
        : 'A change is here once its plan names a metric and it is released. wl learn follows it from there, also when it was not built with wl.',
    ),
    own.length > 0 &&
      h(
        'div',
        { class: 'helped' },
        own.map((result) => {
          const metric = mainMetric(result)
          const { helped, day, next, decision, metrics } = result
          const more = metrics.length - 1
          return h(
            'button',
            { 'data-item': result.run },
            h(
              'span',
              {},
              h('span', { class: 'n' }, result.title),
              h(
                'span',
                { class: 'muted small' },
                result.project,
                more > 0 && `, and ${more} more ${more === 1 ? 'number' : 'numbers'}`,
              ),
            ),
            h('span', {}, metric && drawing(metric, helped)),
            h(
              'span',
              {},
              h(
                'span',
                { class: `verdict ${helped === 'yes' ? 'ok' : helped === 'no' ? 'no' : 'muted'}` },
                VERDICTS[helped],
              ),
              h('br'),
              h(
                'span',
                { class: 'muted small' },
                [
                  day !== undefined ? `Day ${day}` : '',
                  decision ? (DECISIONS[decision] ?? decision) : (next ?? ''),
                ]
                  .filter(Boolean)
                  .join('. '),
              ),
            ),
          )
        }),
      ),
    reached.length > 0 && [
      h('h2', {}, 'Goals'),
      reached.map((goal) =>
        h(
          'section',
          { class: 'goal' },
          h(
            'p',
            {},
            h('b', {}, prose(goal.goal)),
            h('span', { class: 'muted' }, ` · ${goal.project}`),
          ),
          h('p', { class: 'muted' }, goal.says),
          goalChart(goal),
          h(
            'p',
            { class: 'small' },
            goal.attempts.map(({ run, title }, index) => [
              index ? ', ' : 'Its attempts: ',
              work.some((item) => item.run === run)
                ? h('button', { class: 'link', 'data-item': run }, title)
                : title,
            ]),
          ),
        ),
      ),
    ],
  )
}

const LIMITS = {
  tasks: ['tasks today', String],
  'output tokens': ['output tokens today', tokensText],
  seconds: ['of work today', duration],
} as const

const meters = ({ limits }: Factory) =>
  h(
    'div',
    { class: 'meters' },
    limits.map(({ name, used, limit, held }) => {
      const [label, text] = LIMITS[name]
      return h(
        'div',
        { class: 'meter' },
        h('b', {}, `${used === null ? 'not known' : text(used)} of ${text(limit)}`),
        h(
          'div',
          { class: 'track' },
          wide(h('i'), used === null || !limit ? 0 : (used / limit) * 100),
        ),
        h('span', { class: 'muted small' }, held ? `${label}, ${held}` : label),
      )
    }),
  )

const UNTIL: Record<string, string> = {
  planned: 'an approved plan',
  built: 'a build that passed its checks',
  draft: 'a draft pull request',
  ready: 'a pull request that is ready to read',
  integrated: 'its integration branch',
  merged: 'the merge into its main branch',
}

const TURNS = {
  plan: ['var(--line)', 'Plan'],
  build: ['var(--tint)', 'Build'],
  review: ['var(--pine)', 'Review'],
} as const
const LEFT = 190
const SPAN = 620

/** The turns of each task on one line of time, so that a night can be read at a glance. */
function turnsOf({ since, turns = [], stopped }: Factory, readAt: string) {
  if (!turns.length) return null
  const slugs = [...new Set(turns.map(({ slug }) => slug))]
  const from = Math.min(...turns.map(({ at }) => Date.parse(at)), Date.parse(readAt) - 3_600_000)
  const start = Math.max(Date.parse(since), from)
  const end = Date.parse(readAt)
  const x = (at: number) => LEFT + ((Math.min(at, end) - start) / (end - start)) * SPAN
  const height = slugs.length * 38
  const hours = (end - start) / 3_600_000
  const every = [1, 2, 3, 4, 6].find((step) => hours / step <= 8) ?? 6
  const first = new Date(start)
  first.setMinutes(0, 0, 0)
  const marks: number[] = []
  for (let at = first.getTime() + 3_600_000; at <= end; at += 3_600_000)
    if (new Date(at).getHours() % every === 0) marks.push(at)
  return [
    h(
      'div',
      { class: 'scroll' },
      svg(
        'svg',
        {
          ...{ viewBox: `0 0 ${LEFT + SPAN + 20} ${height + 34}`, class: 'turns', role: 'img' },
          'aria-label': `Turns of ${slugs.join(', ')}`,
        },
        marks.map((at) => [
          svg('line', { x1: x(at), x2: x(at), y1: 0, y2: height + 6, stroke: 'var(--line)' }),
          svg(
            'text',
            { x: x(at), y: height + 26, 'text-anchor': 'middle' },
            `${`${new Date(at).getHours()}`.padStart(2, '0')}:00`,
          ),
        ]),
        slugs.map((slug, index) => [
          svg(
            'text',
            { x: 0, y: index * 38 + 24, class: 'name' },
            slug.length > 25 ? `${slug.slice(0, 24)}…` : slug,
          ),
          stopped.some((stop) => stop.slug === slug) &&
            svg('rect', {
              ...{ x: 0, y: index * 38 + 29, height: 4, fill: 'var(--mark)' },
              width: Math.min(slug.length, 25) * 6.4,
            }),
          turns
            .filter((turn) => turn.slug === slug)
            .map(({ at, seconds, step }) => {
              const begins = x(Math.max(start, Date.parse(at)))
              return svg('rect', {
                ...{ x: begins, y: index * 38 + 10, height: 19, rx: 2.5, fill: TURNS[step][0] },
                width: Math.max(4, x(Date.parse(at) + seconds * 1000) - begins - 1),
              })
            }),
        ]),
      ),
    ),
    h(
      'div',
      { class: 'legend' },
      Object.entries(TURNS).map(([step, [, label]]) =>
        h('span', {}, h('i', { class: step }), label),
      ),
    ),
  ]
}

function oneFactory(factory: Factory, { work, readAt }: PageData, several: boolean): Child {
  const { project, standing, did, stopped, policy, problem } = factory
  const linked = (slug: string) => {
    const item = work.find((item) => item.project === project && item.slug === slug)
    return item ? h('button', { class: 'link', 'data-item': item.run }, item.title) : slug
  }
  return h(
    'section',
    {},
    several && h('h2', { class: 'project' }, project),
    problem && h('p', { class: 'no' }, problem),
    standing.map((line) => h('p', { class: 'muted' }, line)),
    factory.limits.length > 0 && meters(factory),
    turnsOf(factory, readAt) && [h('h3', {}, 'Its turns'), turnsOf(factory, readAt)],
    stopped.length > 0 && [
      h('h3', {}, 'What stopped'),
      h(
        'ul',
        { class: 'rows' },
        stopped.map(({ slug, text }) =>
          h(
            'li',
            {},
            h('span', { class: 'no', 'aria-hidden': 'true' }, '!'),
            h('span', {}, linked(slug), h('small', {}, text)),
          ),
        ),
      ),
    ],
    did.length > 0 && [
      h('h3', {}, 'In the last day'),
      h(
        'ol',
        { class: 'story' },
        [...did]
          .reverse()
          .map(({ at, slug, text }) =>
            h(
              'li',
              {},
              h('time', { datetime: at }, moment(at, readAt)),
              h('span', {}, h('span', { class: 'by' }, slug), ` ${text}`),
            ),
          ),
      ),
    ],
    h('h3', {}, 'What it may do'),
    policy?.active
      ? [
          h(
            'p',
            { class: 'lead' },
            `It works by itself up to ${UNTIL[policy.until] ?? policy.until}, on work of these kinds: ${policy.kinds.join(', ')}. ${policy.points.length ? `It may approve for you: ${policy.points.join(', ')}. ` : ''}${policy.withoutWalls ? 'Its turns work without walls: as you, with everything that you can read. ' : ''}This ends on ${moment(policy.expiresAt, readAt)}.`,
          ),
          policy.goals?.map((line) => h('p', { class: 'lead' }, line)),
          policy.warning && h('p', { class: 'lead' }, policy.warning),
          h('div', { class: 'plain' }, command('wl policy show')),
        ]
      : [
          h(
            'p',
            { class: 'lead' },
            policy
              ? 'Its policy ended, so it takes nothing. Grant another one for it to go on.'
              : 'It has no policy, so it takes nothing. Granting one says what it may do and how much it may use.',
          ),
          h('div', { class: 'plain' }, command('wl policy grant')),
        ],
  )
}

/** What each factory did, or how to have one. */
export function factoryView(data: PageData, { project }: Looking) {
  const own = data.factory.filter((factory) => !project || factory.project === project)
  return h(
    'div',
    { class: 'page' },
    h('h1', {}, factoryHeading(own)),
    own.length === 0 && [
      h(
        'p',
        { class: 'lead' },
        'The factory takes tasks of a queue and works on them without you, inside the limits of a policy. Granting one in a project is the first step, and it changes nothing until you confirm it.',
      ),
      h('div', { class: 'plain' }, command('wl policy grant')),
    ],
    own.map((factory) => oneFactory(factory, data, own.length > 1 || !project)),
  )
}
