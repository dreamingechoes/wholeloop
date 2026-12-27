// Milestones and issues through GitLab's API, with the project and sign-in of the code host.
import { type HostItem, type HostText, hostItem, notFound, type PlanHost } from './plan-host.js'

interface RawItem {
  id?: number
  iid?: number
  title?: string
  description?: string | null
  web_url?: string
}
interface Api {
  api<T>(suffix: string, options?: { method?: string; input?: object }): T
  list<T>(suffix: string): T[]
}

const issue = (raw: RawItem): HostItem =>
  hostItem({ number: raw.iid, title: raw.title, body: raw.description, url: raw.web_url })
// The API names a milestone by its global id, unlike an issue.
const milestone = (raw: RawItem): HostItem =>
  hostItem({ number: raw.id, title: raw.title, body: raw.description, url: raw.web_url })
const text = ({ title, body }: HostText) => ({ title, description: body })

/** The milestones and issues of the project. */
export function gitlabPlan({ api, list }: Api): PlanHost {
  return {
    project() {
      const { web_url, visibility } = api<{ web_url: string; visibility?: string }>('')
      return {
        url: new URL(web_url).href,
        public: visibility !== 'private' && visibility !== 'internal',
      }
    },
    milestones: () => list<RawItem>('milestones').map(milestone),
    createMilestone: (input) =>
      milestone(api<RawItem>('milestones', { method: 'POST', input: text(input) })),
    updateMilestone(number, input) {
      api(`milestones/${number}`, { method: 'PUT', input: text(input) })
    },
    milestoneIssues: (number) => list<RawItem>(`milestones/${number}/issues`).map(issue),
    issue(number) {
      try {
        return issue(api<RawItem>(`issues/${number}`))
      } catch (error) {
        if (notFound(error)) return null
        throw error
      }
    },
    createIssue: ({ milestone: milestone_id, ...input }) =>
      issue(api<RawItem>('issues', { method: 'POST', input: { ...text(input), milestone_id } })),
    issuesSince: (moment) =>
      list<RawItem>(`issues?updated_after=${encodeURIComponent(moment.toISOString())}`).map(issue),
    updateIssue(number, input) {
      api(`issues/${number}`, { method: 'PUT', input: text(input) })
    },
  }
}
