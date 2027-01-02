// How wl starts the script that plays the model of a storm (#797). It is the one of a trial of a policy, and it
// also says when a command of its begins and ends, so a client that says nothing is told from a slow one.

import { existsSync, readFileSync } from 'node:fs'
import own from '../../../src/rehearse/stand-ins/client.mjs'
import { at } from './files.mjs'

const ID = 'storm-model'
const entry = (line) => {
  try {
    return JSON.parse(line)
  } catch {
    return {}
  }
}

export default {
  ...own,
  id: ID,
  label: 'The script of the storm',
  headless: {
    ...own.headless,
    silence: {
      minutes: 0.1,
      working(line) {
        const { opens, closes } = entry(line)
        return { opens: opens ? [opens] : [], closes: closes ? [closes] : [] }
      },
    },
  },
  readSession(id) {
    const file = at(`session-${id}.jsonl`)
    if (!existsSync(file)) return null
    return readFileSync(file, 'utf8').trim().split('\n').map(entry)
  },
  session: (env) => env.STORM_MODEL_SESSION || null,
  environment: { sessionVariables: ['STORM_MODEL_SESSION'], configVariables: [] },
  processNames: [ID],
}
