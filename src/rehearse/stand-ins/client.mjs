// How wl starts the script that plays the model of a trial (#688). It is a client module like the one
// that a person can write, so no real client is started, and none has to be installed.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ID = 'rehearsed-model'
const here = fileURLToPath(new URL('.', import.meta.url))
const own = (scope, { home, root }) => join(scope === 'user' ? home : root, `.${ID}`)
const RULE = 'wl *'

export default {
  id: ID,
  label: 'The script of the trial',
  headless: {
    start: ({ prompt, session }) => ({ args: [session ?? 'new', prompt] }),
    trace(output) {
      const said = output
        .split('\n')
        .flatMap((line) => (line.startsWith('{') ? [JSON.parse(line)] : []))
      return Object.assign({ commands: [] }, ...said)
    },
  },
  readSession(id) {
    try {
      const lines = readFileSync(join(here, `session-${id}.jsonl`), 'utf8')
        .trim()
        .split('\n')
      return lines.map((line) => JSON.parse(line))
    } catch {
      return null
    }
  },
  canReadStore: () => true,
  invoke: (skill, args) => `/${skill} ${args}`,
  skillsDir: (scope, context) => join(own(scope, context), 'skills'),
  settingsFile: (scope, context) => join(own(scope, context), 'settings.json'),
  rule: RULE,
  ruleSnippet: JSON.stringify({ allow: [RULE] }),
  hasRule: (text) => text.includes(JSON.stringify(RULE)),
  guidanceFiles: [],
  session: (env) => env.REHEARSED_MODEL_SESSION || null,
  environment: { sessionVariables: ['REHEARSED_MODEL_SESSION'], configVariables: [] },
  processNames: [ID],
}
