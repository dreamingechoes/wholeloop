// Makes the file that npm publishes: npm run pack -- [<folder>]. It packs a copy, because the README of the
// package has complete addresses and the one of the repository does not. A change that is put back at the
// end would stay there when the computer stops in the middle.
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { packedReadme } from './front-page.mjs'

/**
 * Packs the repository of `root` into the folder `to`. `files` is what the commit of the version has. Git
 * says it, unless a test knows what the next commit will have.
 */
export function pack(root, to, { env = process.env, files = undefined } = {}) {
  const git = (...args) => execFileSync('git', args, { cwd: root, env, encoding: 'utf8' })
  const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  const tag = `v${manifest.version}`
  // Before the version has its tag, what will have it is the commit that is packed.
  const tagged = git('tag', '--list', tag).trim() !== ''
  const committed = () =>
    git('ls-tree', '-r', '-z', '--name-only', tagged ? tag : 'HEAD')
      .split('\0')
      .filter(Boolean)
  const { page, problems } = packedReadme(
    readFileSync(join(root, 'README.md'), 'utf8'),
    tag,
    files ?? committed(),
  )
  if (problems.length) throw new Error(problems.join('\n'))
  const copy = mkdtempSync(join(tmpdir(), 'wl-pack-'))
  try {
    for (const name of ['LICENSE', ...manifest.files])
      if (existsSync(join(root, name)))
        cpSync(join(root, name), join(copy, name), { recursive: true, verbatimSymlinks: true })
    writeFileSync(join(copy, 'README.md'), page)
    // They are for whoever works on wl, and need files that the package does not have. The npm of
    // Node.js 22 runs prepare here even with --ignore-scripts.
    // `private` stays in the repository, where npm publish would send its folder and not this file.
    const { scripts: _, private: _private, ...published } = manifest
    writeFileSync(join(copy, 'package.json'), `${JSON.stringify(published, null, 2)}\n`)
    const [{ filename }] = JSON.parse(
      execFileSync('npm', ['pack', '--json', '--ignore-scripts', '--pack-destination', to], {
        cwd: copy,
        env,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      }),
    )
    return { file: join(to, filename), tag, tagged }
  } finally {
    rmSync(copy, { recursive: true, force: true })
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = dirname(dirname(fileURLToPath(import.meta.url)))
  try {
    // npm publish without a file would send the README of the repository, with its relative addresses.
    if (process.argv[2] === '--refuse')
      throw new Error(
        'Publish the file that npm run pack makes: npm publish ./wholeloop-<version>.tgz',
      )
    const { file, tag, tagged } = pack(root, resolve(process.argv[2] ?? '.'))
    console.log(`Packed ${file}`)
    if (!tagged)
      console.log(
        `Its page points to ${tag}, which does not exist yet. Create it on this commit before you publish.`,
      )
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  }
}
