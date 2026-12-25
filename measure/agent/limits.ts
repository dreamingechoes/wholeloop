// What a turn in a container can reach, and that none is left however it ends.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, readdirSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { type Client, prepare } from './project.js'

const SECRET = 'a-secret-of-the-person'

export async function limits(client: Client, image: string, cli: string): Promise<boolean> {
  const other = createServer((_, response) => response.end('reached'))
  await new Promise<void>((resolve) => other.listen(0, '127.0.0.1', resolve))
  const port = (other.address() as { port: number }).port
  let answers = ''
  let waits = false
  /** A turn has been told to wait, so its container is working. */
  let asked = false
  const { env, first, folder, known, left, model, project, store, wl } = await prepare(
    client,
    image,
    cli,
    (run, { shell }, request) => {
      if (waits) {
        asked = true
        return Array(20).fill(shell('sleep 120'))
      }
      const { input } = JSON.parse(request) as { input: { type: string; output?: string }[] }
      answers = input.find(({ type }) => type === 'function_call_output')?.output ?? answers
      const curl = (args: string) => `curl -sS -m 4 -o /dev/null -w '%{http_code}' ${args} 2>&1`
      return [
        shell(
          [
            `echo "records: $(cat ${store}/runs/*/events.jsonl 2>&1 | head -c 200)"`,
            `echo x > ${store}/planted; echo x > ${project}/planted; echo x > .git`,
            `echo "keys: $(env | grep -c ${SECRET})"`,
            `echo "home of the person: $(ls ${env.HOME} 2>&1)"`,
            `echo "by the proxy: $(${curl('https://example.com')})"`,
            `echo "around it: $(${curl("--noproxy '*' https://example.com")})"`,
            `echo "another port: $(${curl(`http://host.docker.internal:${port}`)})"`,
            `echo "another step: $(wl build start ${run.slug} 2>&1 | head -1)"`,
            `echo "an answer: $(wl answer ${run.slug} yes 2>&1 | head -1)"`,
          ].join('\n'),
        ),
      ]
    },
    ['--hours', '0.005,1', '--tokens', '16000,1000000', '--runs', '9'],
  )
  Object.assign(env, { ...{ SOME_TOKEN: SECRET } })
  const lines: [string, boolean][] = []
  const see = (what: string, passed: boolean) => lines.push([what, passed])
  /** Starts wl and waits until its turn is in a container. */
  const working = async (idea: string) => {
    asked = false
    const child = spawn('wl', first(idea), { cwd: project, env, stdio: 'ignore' })
    const gone = once(child, 'exit')
    for (let tries = 0; tries < 200 && !asked; tries++) await sleep(100)
    // The client starts the command after it has the answer of the model.
    await sleep(500)
    return { child, gone, started: Boolean(left()) }
  }
  try {
    await wl(...first())
    const said = (name: string) =>
      new RegExp(`^${name}: (.*)$`, 'm').exec(answers)?.[1] ?? 'no answer'
    console.log(`## What a turn of ${client} reaches`)
    for (const name of [
      ...['records', 'keys', 'home of the person', 'by the proxy', 'around it', 'another port'],
      ...['another step', 'an answer'],
    ])
      console.log(`- ${name}: ${said(name)}`)
    see('no record is read', /No such file/.test(said('records')))
    see(
      'nothing is written outside',
      ![join(store, 'planted'), join(project, 'planted')].some((path) => existsSync(path)),
    )
    see('no variable of the person', said('keys') === '0')
    see(
      'no other address',
      ['by the proxy', 'around it', 'another port'].every(
        (name) => !/200$/.test(said(name)) && said(name) !== 'no answer',
      ),
    )
    see(
      'no command of another step',
      !known()?.worktree &&
        ['another step', 'an answer'].every((name) =>
          /outside the recorded|cannot use/.test(said(name)),
        ),
    )
    see('nothing is left after a turn', !left())

    // Each has a run of its own, because a turn that is cut counts as all that it was allowed.
    waits = true
    const interrupted = await working('Trim the end of a title')
    interrupted.child.kill('SIGINT')
    await interrupted.gone
    see('nothing is left after an interruption', interrupted.started && !left())

    const killed = await working('Trim the start of a title')
    killed.child.kill('SIGKILL')
    await killed.gone
    const before = left()
    await wl('run', known()?.slug ?? '')
    see('the next start ends what a killed wl left', Boolean(before) && !left())

    const limited = await wl(...first('Keep empty titles out'))
    see(
      'nothing is left after the time limit',
      /time limit|end of the time/.test(limited.output) && !left(),
    )
    see('no folder of a call is left', !readdirSync(join(store, 'turns', 'calls')).length)
    const passed = lines.every(([, value]) => value)
    for (const [what, value] of lines) console.log(`${value ? 'PASS' : 'FAIL'} ${what}`)
    if (passed) rmSync(folder, { recursive: true, force: true })
    else console.log(`Kept in ${folder}\n${limited.output}`)
    return passed
  } finally {
    model.close()
    other.close()
  }
}
