// One piece of work, in the order of the questions of a person who opens it: what is asked, how far it
// is, whether it helped, how it is proven, what happened and what it cost.
import { AIMED, decide } from './decide.js'
import { type Child, command, h, prose, svg, wide } from './dom.js'
import { goalChart } from './goal.js'
import {
  duration,
  type Metric,
  metricName,
  moment,
  needsYou,
  type PageData,
  type Result,
  tokensText,
  valueText,
  type Work,
} from './model.js'

type Phase = Work['phases'][number]
const CLASSES = {
  done: 'done',
  current: 'now',
  stopped: 'bad',
  'not needed': 'skip',
  'not yet': 'next',
  'not seen': 'unseen',
} as const satisfies Record<Phase['state'], string>
/** The mark of the current phase is yellow only when the person is who moves it. */
const phaseClass = (item: Work, { state }: Phase) =>
  `${CLASSES[state]}${needsYou(item) ? '' : ' busy'}`

/** The phases as small marks, with the same in words for whoever does not see them. */
export const pips = (item: Work) =>
  h(
    'span',
    {
      class: 'pips',
      role: 'img',
      'aria-label': item.phases.map(({ name, state }) => `${name}: ${state}`).join(', '),
    },
    item.phases.map((phase) => h('i', { class: phaseClass(item, phase) })),
  )

function track(item: Work, back: boolean) {
  const { phases } = item
  const x = (index: number) => `${index * 20 + 0.8}%`
  const colour: Partial<Record<Phase['state'], string>> = {
    done: 'var(--pine)',
    current: needsYou(item) ? 'var(--mark)' : 'var(--surface)',
    stopped: 'var(--fail)',
  }
  const going = ['done', 'current', 'stopped']
  const line = (attributes: Record<string, string | number>) => svg('line', attributes)
  return svg(
    'svg',
    { 'aria-hidden': 'true', class: back ? 'back-line' : '' },
    phases.slice(0, -1).map(({ state }, index) =>
      line({
        ...{ x1: x(index), x2: x(index + 1), y1: 16, y2: 16, 'stroke-width': 3 },
        stroke:
          state === 'done' && going.includes(phases[index + 1]?.state ?? '')
            ? 'var(--pine)'
            : 'var(--line)',
        ...(state === 'not seen' ? { 'stroke-dasharray': '3 6' } : {}),
      }),
    ),
    phases.map(({ state }, index) => {
      const at = state === 'current' || state === 'stopped'
      return svg('circle', {
        ...{ cx: x(index), cy: 16, r: at ? 9 : 6.5, fill: colour[state] ?? 'var(--ground)' },
        stroke: state === 'current' ? 'var(--ink)' : (colour[state] ?? 'var(--muted)'),
        'stroke-width': state === 'current' ? 3 : colour[state] ? 2 : 1.6,
        ...(state === 'not seen' ? { 'stroke-dasharray': '2.5 3' } : {}),
      })
    }),
    back &&
      [
        { x1: x(4), x2: x(4), y1: 24, y2: 42 },
        { x1: x(0), x2: x(4), y1: 42, y2: 42 },
        { x1: x(0), x2: x(0), y1: 26, y2: 42 },
      ].map((place) => line({ ...place, stroke: 'var(--pine)', 'stroke-width': 2 })),
  )
}

const itemLink = (item: Work) => h('button', { class: 'link', 'data-item': item.run }, item.title)
const joined = (items: readonly Work[]) =>
  items.flatMap((item, index) => [index ? ' and ' : '', itemLink(item)])

function loop(item: Work, led: readonly Work[]) {
  const words: Partial<Record<Phase['state'], string>> = { 'not yet': 'Not yet' }
  return h(
    'div',
    { class: 'loop' },
    track(item, led.length > 0 && item.phases.at(-1)?.state === 'done'),
    h(
      'ol',
      { class: 'stops' },
      item.phases.map((phase) =>
        h(
          'li',
          { class: phaseClass(item, phase) },
          h('b', {}, phase.name),
          h('p', {}, phase.text || words[phase.state] || ''),
        ),
      ),
    ),
    led.length > 0 && h('p', { class: 'small led' }, 'It led to ', joined(led), '.'),
  )
}

const LONG = 200
/** A model can say a lot before its question, so a long one comes after the line that sums it up. */
function ask(item: Work, path: string) {
  if (!item.ask) return null
  if (item.ask.reason) return decide(item.ask, item.says, !needsYou(item), path)
  const { question, why, next, commands, can } = item.ask
  const long = question.length > LONG || question.includes('\n')
  const said = commands.join(' ') === next
  return h(
    'div',
    { class: needsYou(item) ? 'ask' : 'ask calm' },
    h('strong', {}, h('span', {}, prose(long ? item.says : question))),
    long && h('p', { class: 'whole' }, prose(question)),
    why && h('p', {}, prose(why)),
    !said && h('p', {}, next),
    (can?.map((one) => one.command) ?? commands).map(command),
    commands.length > 0 &&
      h(
        'p',
        { class: 'small' },
        can ? [AIMED, ' Or say it to your coding client in '] : 'Run it in ',
        h('span', { class: 'mono' }, path),
        '.',
      ),
  )
}

const metRow = ({ met, note }: Metric): Child =>
  met === null
    ? h('span', { class: 'muted' }, 'not compared')
    : h('span', { class: met ? 'ok' : 'no', title: note }, met ? 'met' : 'not met')

function impact({ metrics }: Result) {
  const notes = metrics.flatMap(({ metric, note }) => (note ? [`${metric}: ${note}`] : []))
  return [
    h('h2', {}, 'Before and after'),
    h(
      'div',
      { class: 'scroll' },
      h(
        'table',
        {},
        h(
          'tr',
          {},
          h('th', {}, 'What was measured'),
          h('th', { class: 'num' }, 'Before'),
          h('th', { class: 'num' }, 'After'),
          h('th', {}, 'Target'),
          h('th', {}, 'How it is known'),
        ),
        metrics.map((metric) =>
          h(
            'tr',
            {},
            h('td', {}, metricName(metric)),
            h('td', { class: 'num' }, valueText(metric.before, metric.unit)),
            h('td', { class: 'num' }, h('b', {}, valueText(metric.after, metric.unit))),
            h('td', {}, metric.target, ' ', metRow(metric)),
            h('td', { class: 'muted' }, metric.evidence ?? 'not read yet'),
          ),
        ),
      ),
    ),
    notes.map((note) => h('p', { class: 'small muted note' }, note)),
  ]
}

const MARKS = {
  met: ['ok', '✓', 'met'],
  'not met': ['no', '✗', 'not met'],
  'not proven': ['muted', '○', 'not proven yet'],
  'for the person': ['muted', '○', 'for you to check'],
} as const

const criteria = (item: Work) => [
  h('h2', {}, 'What it has to do, and how it is proven'),
  h(
    'ul',
    { class: 'rows' },
    item.criteria.map(({ text, state, proof }) => {
      const [name, mark, label] = MARKS[state]
      return h(
        'li',
        {},
        h('span', { class: name, role: 'img', 'aria-label': label }, mark),
        h('span', {}, prose(text), h('small', {}, proof ? `${label}, ${proof}` : label)),
      )
    }),
  ),
]

const reserved = (rules: NonNullable<Work['reserved']>, note: string | undefined) => [
  h('h2', {}, 'Checks that the builder did not see'),
  note && h('p', {}, note),
  h(
    'ul',
    { class: 'rows' },
    rules.map(({ rule, passed, accepted }) => {
      const [name, mark, label] = MARKS[passed ? 'met' : 'not met']
      return h(
        'li',
        {},
        h('span', { class: name, role: 'img', 'aria-label': label }, mark),
        h(
          'span',
          {},
          prose(rule),
          h('small', {}, accepted ? `${label}, and you accepted it: ${accepted}` : label),
        ),
      )
    }),
  ),
]

const altered = (lines: readonly string[]) => [
  h('h2', {}, 'It alters how it is checked'),
  h(
    'ul',
    { class: 'rows' },
    lines.map((line) =>
      h('li', {}, h('span', { class: 'no', role: 'img' }, '!'), h('span', {}, line)),
    ),
  ),
]

const review = ({ of, passed, angles }: NonNullable<Work['review']>) => [
  h('h2', {}, of === 'plan' ? 'Review of the spec' : 'Review'),
  h(
    'table',
    {},
    angles.map(({ angle, score, minimum, by }) =>
      h(
        'tr',
        {},
        h('td', { class: 'name' }, angle, by && h('small', {}, by)),
        h(
          'td',
          {},
          score === null
            ? h('span', { class: 'muted' }, 'Nothing to look at')
            : wide(h('div', { class: 'bar' }), score * 10),
        ),
        h(
          'td',
          { class: 'num score' },
          score === null ? '' : `${score} of 10`,
          score !== null && minimum !== undefined && score < minimum
            ? h('small', { class: 'no' }, `needs ${minimum}`)
            : null,
        ),
      ),
    ),
  ),
  passed === false &&
    h('p', { class: 'small muted note' }, 'It did not pass, so the work goes on or waits for you.'),
]

const story = (item: Work, readAt: string) => [
  h('h2', {}, 'What happened'),
  h(
    'ol',
    { class: 'story' },
    [...item.story]
      .reverse()
      .map(({ at, text }) =>
        h('li', {}, h('time', { datetime: at }, moment(at, readAt)), h('span', {}, prose(text))),
      ),
  ),
  h(
    'p',
    { class: 'small muted note' },
    'Every turn and check: ',
    h('code', {}, `wl log ${item.slug}`),
  ),
]

function recorded(rows: NonNullable<Work['history']>) {
  return [
    h('h2', {}, 'Recorded work'),
    h(
      'ol',
      { class: 'rows' },
      rows.map(({ phase, round, result, readers, tokens, current }) =>
        h(
          'li',
          current ? { 'aria-current': 'step' } : {},
          h('span', { class: current ? 'now' : 'muted' }, current ? '●' : '·'),
          h(
            'span',
            {},
            h('b', {}, phase, ' ', String(round)),
            ' · ',
            result,
            readers.length > 0 && h('small', {}, readers.join(', ')),
            h('small', {}, tokens === null ? 'Usage unknown' : `${tokensText(tokens)} tokens`),
          ),
        ),
      ),
    ),
  ]
}

function cost({ cost: { state, steps, tokens, seconds, reason } }: Work) {
  if (!steps.length && !reason) return []
  const most = Math.max(1, ...steps.map((step) => step.tokens ?? 0))
  const spent = (tokens: number | null | undefined, seconds: number) =>
    `${tokens == null ? 'tokens not known' : `${tokensText(tokens)} tokens`}, ${duration(seconds)}`
  return [
    h('h2', {}, 'What it cost'),
    steps.length > 0 &&
      h(
        'table',
        {},
        steps.map((step) =>
          h(
            'tr',
            {},
            h('td', { class: 'name' }, step.step),
            h(
              'td',
              {},
              step.tokens !== null && wide(h('div', { class: 'bar' }), (step.tokens / most) * 100),
            ),
            h('td', { class: 'num spent' }, spent(step.tokens, step.seconds)),
          ),
        ),
        seconds !== undefined &&
          h(
            'tr',
            {},
            h('td', {}, h('b', {}, 'Total')),
            h('td', {}),
            h('td', { class: 'num' }, h('b', {}, spent(tokens, seconds))),
          ),
      ),
    state !== 'known' &&
      reason &&
      h('p', { class: 'small muted note' }, `Not all known: ${reason}`),
  ]
}

/** The page of one piece of work, or nothing when it is not there any more. */
export function detail(item: Work | undefined, data: PageData): Child {
  if (!item) return null
  const { work, results, projects, readAt } = data
  const result = results.find(({ run }) => run === item.run)
  const goal = data.goals?.find(({ run }) => run === item.goal)
  const path = projects.find(({ name }) => name === item.project)?.path ?? item.project
  const near = work.filter(({ project }) => project === item.project)
  const led = near.filter(({ follows }) => follows === item.slug)
  const inside = near.filter(({ partOf }) => partOf === item.slug)
  const whole = near.find(({ slug }) => slug === item.partOf)
  const address = /^https?:\/\//.test(item.pullRequest ?? '') ? item.pullRequest : undefined
  return [
    h('button', { class: 'back', 'data-back': true }, 'Back to the list'),
    h(
      'p',
      { class: 'muted small' },
      `${item.project} · `,
      h('span', { class: 'mono' }, item.slug),
      item.outside && [' · ', h('span', { class: 'tag' }, 'Not built with wl')],
      whole && [' · part of ', itemLink(whole)],
      address && [
        ' · ',
        h(
          'a',
          { class: 'link', href: address, rel: 'noreferrer noopener', target: '_blank' },
          'Pull request',
        ),
      ],
    ),
    h('h1', {}, item.title),
    h('p', { class: 'muted' }, item.state ?? item.says),
    item.unreadable?.map((line) => h('p', { class: 'no small' }, line)),
    ask(item, path),
    loop(item, led),
    goal && [
      h('h2', {}, 'The goal it works for'),
      h('p', { class: 'muted goal' }, prose(goal.goal), h('br'), goal.says),
      goalChart(goal),
    ],
    result && impact(result),
    inside.length > 0 && [
      h('h2', {}, 'Its parts'),
      h(
        'ul',
        { class: 'rows wide' },
        inside.map((part) => h('li', {}, h('span', {}, itemLink(part), h('small', {}, part.says)))),
      ),
    ],
    item.criteria.length > 0 && criteria(item),
    item.reserved && reserved(item.reserved, item.reservedNote),
    item.altered && altered(item.altered),
    item.history?.length ? recorded(item.history) : [],
    item.review && review(item.review),
    item.story.length > 0 && story(item, readAt),
    cost(item),
  ]
}
