// npm run measure:power (#798): a real store and a real factory on a disk that loses its power in each moment that
// matters, in a container. It proves the order of the writes and the recovery, and not that a real disk keeps its word.
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const IMAGE = 'node:22-bookworm'
const USAGE =
  'npm run measure:power -- [--image <image>] [actions|replaced|decided|time] [<rounds>] [before|asked|done|told]'

export function main(args: string[]): number {
  const at = args.indexOf('--image')
  const image = at < 0 ? IMAGE : args.splice(at, 2)[1]
  if (!image || args.some((one) => one.startsWith('--'))) {
    console.error(`Usage: ${USAGE}`)
    return 2
  }
  const folder = mkdtempSync(join(tmpdir(), 'wl-power-'))
  const file = join(folder, 'inside.mjs')
  try {
    execFileSync(process.execPath, [
      'scripts/measure.mjs',
      '--write',
      file,
      'measure/power/inside.ts',
    ])
    const { status } = spawnSync(
      'docker',
      [
        ...['run', '--rm', '--init', '--privileged', '--network', 'none', '--pull', 'missing'],
        // The disk that is cut is a file in this memory, so nothing of this computer is at risk.
        ...['--tmpfs', '/outside:size=3g,exec', '--workdir', '/wholeloop'],
        ...['--volume', `${resolve('.')}:/wholeloop:ro`, '--volume', `${folder}:/trial:ro`],
        ...[image, 'node', '/trial/inside.mjs', ...args],
      ],
      { stdio: 'inherit' },
    )
    return status ?? 1
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
}
