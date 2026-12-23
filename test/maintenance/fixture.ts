// A repository with a routine that prints what a file outside the checkout holds.
import { writeFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { run } from '../../src/cli/run.js'
import { listRuns } from '../../src/state/runs.js'
import { appendEvent } from '../../src/state/store.js'
import { isolatedClientEnv, memoryIo } from '../helpers/io.js'
import { run as command, IN_CHECKOUT, tempDir, tempRepo } from '../helpers/temp.js'

export const proposed = (id: string, title = `Update ${id}`, type = 'fix') => ({
  id,
  title,
  body: `Type: ${type}\n\n${id} is behind.\n\n## Acceptance criteria\n- [ ] ${id} is updated — checked by test "collapses repeated spaces"\n`,
})

export function maintained(files: Record<string, string> = {}) {
  const repo = tempRepo({ 'README.md': '# Fixture\n', ...IN_CHECKOUT, ...files })
  const store = tempDir()
  const bin = tempDir()
  const output = join(bin, 'proposals')
  const env: NodeJS.ProcessEnv = {
    ...isolatedClientEnv(),
    WHOLELOOP_HOME: store,
    PATH: `${bin}${delimiter}${process.env.PATH ?? ''}`,
  }
  const place = { root: repo, store }
  const wl = async (...args: string[]) => {
    const io = memoryIo(repo, env)
    const code = await run(args, io)
    const out = io.stdout.join('\n')
    return { code, out, err: io.stderr.join('\n'), json: () => JSON.parse(out) }
  }
  return {
    repo,
    store,
    bin,
    env,
    place,
    output,
    wl,
    prints: (items: unknown) =>
      writeFileSync(output, typeof items === 'string' ? items : JSON.stringify(items)),
    bind: (source = `cat ${output}`, name = 'dependencies') =>
      wl('config', 'bind', `maintenance.${name}`, 'command', source, '--user'),
    runs: () => listRuns(store, { repo }),
    changes: () => command(repo, 'git', ['status', '--porcelain']),
    /** A run that the routine or the person started, without a client. */
    started(
      item: ReturnType<typeof proposed>,
      { slug = item.id, policy }: { slug?: string; policy?: string } = {},
    ) {
      const id = `${slug}-fixture`
      const add = (event: Parameters<typeof appendEvent>[3]) => appendEvent(store, id, repo, event)
      add({
        type: 'plan.started',
        slug,
        workType: 'fix',
        idea: item.title,
        issue: null,
        tracker: { id: `dependencies/${item.id}`, title: item.title, body: item.body, url: '' },
        maintenance: { routine: 'dependencies', item: item.id, ...(policy ? { policy } : {}) },
      })
      return { id, slug, add }
    },
  }
}
