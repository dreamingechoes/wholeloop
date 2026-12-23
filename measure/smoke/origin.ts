// A push starts about ten processes. A fixture only needs what the push leaves behind on both
// sides, so these copy it. Every push that wl makes in a fixture is still a real one.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const REMOTE_MAIN = 'refs/remotes/origin/main'

/** What the first push of main with `-u` leaves, in a repository that has no remote yet. */
export function firstPush(project: string, origin: string) {
  const own = join(project, '.git')
  const config = readFileSync(join(own, 'config'), 'utf8')
  cpSync(own, origin, { recursive: true })
  rmSync(join(origin, 'index'))
  writeFileSync(join(origin, 'config'), config.replace('bare = false', 'bare = true'))
  writeFileSync(
    join(own, 'config'),
    `${config}[remote "origin"]\n\turl = ${origin}\n\tfetch = +refs/heads/*:refs/remotes/origin/*\n[branch "main"]\n\tremote = origin\n\tmerge = refs/heads/main\n`,
  )
  mkdirSync(join(own, 'refs/remotes/origin'), { recursive: true })
  cpSync(join(own, 'refs/heads/main'), join(own, REMOTE_MAIN))
}

/** What pushing one more commit of main leaves, while nobody else has changed the origin. */
export function pushMain(project: string, origin: string) {
  const own = join(project, '.git')
  const main = readFileSync(join(own, 'refs/heads/main'), 'utf8')
  if (
    readFileSync(join(origin, 'refs/heads/main'), 'utf8') !==
    readFileSync(join(own, REMOTE_MAIN), 'utf8')
  )
    throw new Error('The fixture origin has commits that its checkout does not know.')
  // Git writes its objects as read-only files, and one with the same name has the same content.
  cpSync(join(own, 'objects'), join(origin, 'objects'), { recursive: true, force: false })
  writeFileSync(join(origin, 'refs/heads/main'), main)
  writeFileSync(join(own, REMOTE_MAIN), main)
}
