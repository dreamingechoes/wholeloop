// A goal as a line that goes down or up to its target. What did not help is drawn apart, so that the
// eye follows only what counts (#605).
import { type Child, h, svg } from './dom.js'
import { cut, type Goal, heights, pointsOf, valueText } from './model.js'

const WIDTH = 620
const LEFT = 54
const TOP = 26
const HEIGHT = 150

/** The chart of a goal, or nothing before its first number. It is also told in words. */
export function goalChart(goal: Goal): Child {
  const points = pointsOf(goal)
  const { line, unit, metric } = goal
  if (!points.length) return null
  const target = line?.value ?? null
  const y = (value: number) => TOP + heights(points, target, HEIGHT)(value)
  const step = Math.min(150, (WIDTH - LEFT - 70) / Math.max(1, points.length - 1))
  const x = (index: number) => LEFT + index * step
  const said = points.map(({ name, label, value, kept }) =>
    kept ? `${name}: ${label}` : `${name}: ${valueText(value, unit)}, ${label.toLowerCase()}`,
  )
  let solid = 0
  const lines = points.slice(1).flatMap((point, position) => {
    const index = position + 1
    const from = point.kept ? solid : position
    if (point.kept) solid = index
    return svg('line', {
      ...{ x1: x(from), y1: y(points[from]?.value ?? 0), x2: x(index), y2: y(point.value) },
      ...(point.kept
        ? { stroke: 'var(--ink)', 'stroke-width': 2.5 }
        : { stroke: 'var(--muted)', 'stroke-width': 2, 'stroke-dasharray': '3 5' }),
    })
  })
  return h(
    'div',
    { class: 'scroll' },
    svg(
      'svg',
      {
        ...{ viewBox: `0 0 ${WIDTH} ${TOP + HEIGHT + 40}`, class: 'goal-line', role: 'img' },
        'aria-label': `${metric}. ${said.join('. ')}. The goal is ${goal.target}.`,
      },
      target !== null && [
        svg('line', {
          ...{ x1: 40, x2: WIDTH - 20, y1: y(target), y2: y(target) },
          ...{ stroke: 'var(--good)', 'stroke-width': 2, 'stroke-dasharray': '6 5' },
        }),
        svg(
          'text',
          { x: WIDTH - 20, y: y(target) - 7, 'text-anchor': 'end', class: 'target' },
          `Goal: ${valueText(target, unit)}`,
        ),
      ],
      lines,
      points.map(({ name, label, value, kept, open }, index) => [
        svg('circle', {
          ...{ cx: x(index), cy: y(value), r: open ? 8 : 6 },
          fill: kept ? 'var(--ink)' : open ? 'var(--surface)' : 'var(--ground)',
          ...(kept ? {} : { stroke: open ? 'var(--ink)' : 'var(--muted)', 'stroke-width': 2 }),
        }),
        svg(
          'text',
          {
            ...{ x: x(index), y: y(value) - 14 },
            ...{ 'text-anchor': 'middle', class: kept ? 'strong' : '' },
          },
          label,
        ),
        svg(
          'text',
          { x: x(index), y: TOP + HEIGHT + 28, 'text-anchor': 'middle' },
          cut(name, Math.floor(step / 7.5)),
        ),
      ]),
    ),
  )
}
