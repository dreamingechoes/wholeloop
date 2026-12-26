// What somebody can do to a task while its work goes on, and what the person reads of it.
import { QUEUE } from '../../measure/smoke/factory.js'

const [ITEM] = QUEUE
/** What somebody can do to the task, and what the person reads. */
export const STOPS = [
  [{ state: 'CLOSED' }, 'It was closed.'],
  [{ assignees: [{ login: 'grace' }] }, 'It was assigned to grace.'],
  [
    { body: `${ITEM.body}- [ ] Tabs collapse too\n` },
    'It asks for something new: “Tabs collapse too”.',
  ],
  [
    {
      body: `${ITEM.body}
## Measurement plan
| Metric | Kind | Baseline | Target | Source | Window | Closing rule |
| --- | --- | --- | --- | --- | --- | --- |
| clean-titles | adoption | 80% | at least 95% | metric.clean-titles | one week | close Friday |
`,
    },
    'It asks for something new: “clean-titles, adoption, at least 95%, one week, metric.clean-titles, close Friday”.',
  ],
] as const
