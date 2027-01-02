// Takes the samples of a trial while it happens, and makes its tables from them and from the records (#795).
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { definitionText, systemOf } from '../../src/service/definition.js'
import { projectsRoot, storeRoot } from '../../src/state/location.js'
import { askHost, type HostAnswer } from './actions.js'
import { addSample, keepSampling, type Sample, takeSample } from './sample.js'
import { tablesOf } from './tables.js'
import { FILES, linesOf, ownNames, readTrial, requireNoNames } from './trial.js'

const USAGE = 'npm run measure:trial -- sample|watch|service|host|tables <folder>'
const TABLES = 'tables.md'
const OWN = 'names.md'

const COMMANDS: Record<string, (folder: string, env: NodeJS.ProcessEnv) => unknown> = {
  /** One sample now. */
  sample(folder, env) {
    readTrial(folder)
    addSample(join(folder, FILES.samples), takeSample(storeRoot(env), projectsRoot(env)))
  },
  watch: (folder, env) =>
    keepSampling(() => COMMANDS.sample?.(folder, env), readTrial(folder).every),
  /** What the system needs to go on with the samples after a restart. A person puts it in its place. */
  service(folder, env) {
    const system = systemOf(process.platform)
    if (!system) throw new Error('Nothing is known about the services of this system. Use watch.')
    readTrial(folder)
    console.log(
      definitionText(system, 'dev.wholeloop.trial', {
        ...{ root: process.cwd(), shell: env.SHELL ?? '/bin/sh', program: 'npm' },
        args: ['run', 'measure:trial', '--', 'watch', folder],
      }),
    )
  },
  /** Asks the code host once, because the tables have to come out the same without it. */
  host(folder, env) {
    const { repositories, from } = readTrial(folder)
    writeFileSync(
      join(folder, FILES.host),
      `${JSON.stringify(askHost(repositories, new Date(from).toISOString(), env), null, 2)}\n`,
    )
  },
  tables(folder, env) {
    const [host, notes] = [FILES.host, FILES.notes].map((name) => join(folder, name))
    const { found, lost } = linesOf<Sample>(join(folder, FILES.samples))
    const { published, own, names } = tablesOf({
      ...{ trial: readTrial(folder), store: storeRoot(env), samples: found, lost },
      host:
        host && existsSync(host) ? (JSON.parse(readFileSync(host, 'utf8')) as HostAnswer) : null,
      notes:
        notes && existsSync(notes) ? readFileSync(notes, 'utf8').split('\n').filter(Boolean) : [],
    })
    requireNoNames(published, [...names, ...ownNames(env)])
    writeFileSync(join(folder, TABLES), published)
    writeFileSync(join(folder, OWN), own)
    console.log(`Wrote ${join(folder, TABLES)}. The real names are in ${OWN}, which is only yours.`)
  },
}

export async function main([command = '', folder = '']: string[], env = process.env) {
  const act = Object.hasOwn(COMMANDS, command) && COMMANDS[command]
  if (!act || !folder) {
    console.error(USAGE)
    return 2
  }
  try {
    await act(resolve(folder), env)
    return 0
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    return 1
  }
}
