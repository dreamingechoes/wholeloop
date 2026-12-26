// The programs that play the services of an invented project, for wl tour and for the trial of a policy
// (#622, #688). They run as files of their own, so the binary carries their text.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const FILES = {
  'host.cjs': 'src/hosts/stand-in',
  'service.cjs': 'src/rehearse/stand-ins',
  'clock.mjs': 'src/rehearse/stand-ins',
  'client.mjs': 'src/rehearse/stand-ins',
  'model.mjs': 'src/rehearse/stand-ins',
}

export const readStandIns = (root) =>
  Object.fromEntries(
    Object.entries(FILES).map(([name, folder]) => [
      name,
      readFileSync(join(root, folder, name), 'utf8'),
    ]),
  )
